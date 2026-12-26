import { schema } from "@adulting/database";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Email, SendEmailOptions } from "./email";
import { householdOf } from "./households";
import type { ReminderMailer } from "./reminder-email";
import { sweepReminders } from "./reminders";
import { origin, testApp } from "./test-helpers";

type Inbox = { id: string; title: string; read: boolean }[];

async function setup() {
  const base = await testApp();
  const { app, db } = base;
  const mail = { sent: [] as (Email & SendEmailOptions)[], failing: false };
  const mailer: ReminderMailer = {
    appUrl: origin,
    sendEmail: async (email, options) => {
      if (mail.failing) throw new Error("Resend is down");
      if (!mail.sent.some((each) => each.idempotencyKey === options.idempotencyKey))
        mail.sent.push({ ...email, ...options });
      return "sent";
    },
  };
  const signIn = async (email: string) => (await base.signIn(email)).cookie;

  async function request(cookie: string, method: string, path: string, body?: unknown) {
    const res = await app.request(path, {
      method,
      headers: { "content-type": "application/json", origin, cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    expect(res.status).toBeLessThan(300);
    return (res.status === 204 ? undefined : await res.json()) as { id: string };
  }

  async function signUp(name: string) {
    const email = `${name}@example.com`;
    const { cookie } = await base.signUp(name, email);
    await request(cookie, "PATCH", "/api/v1/preferences", { timeZone: "America/Denver" });
    return { cookie, email };
  }

  const inbox = async (cookie: string) =>
    (await (await app.request("/api/v1/reminders", { headers: { origin, cookie } })).json()) as Inbox;

  const unread = async (cookie: string) =>
    (await (await app.request("/api/v1/reminders/unread-count", { headers: { origin, cookie } })).json()) as {
      count: number;
    };

  async function userIdOf(email: string) {
    const [row] = await db.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.email, email));
    return row!.id;
  }

  /** Puts the Partner straight in, as joining does (#133). */
  async function joinHousehold(partnerEmail: string, ownerEmail: string) {
    const household = (await householdOf(db, await userIdOf(ownerEmail)))!;
    const joinedAt = new Date();
    await db
      .update(schema.householdMember)
      .set({ householdId: household.id, role: "partner", joinedAt, createdAt: joinedAt })
      .where(eq(schema.householdMember.userId, await userIdOf(partnerEmail)));
  }

  const failEmails = (failing: boolean) => {
    mail.failing = failing;
  };

  return {
    db,
    signUp,
    signIn,
    request,
    inbox,
    unread,
    mail,
    failEmails,
    userIdOf,
    joinHousehold,
    sweep: () => sweepReminders(db, mailer),
  };
}

function at(instant: string) {
  vi.setSystemTime(new Date(instant));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2026-10-20T12:00:00Z");
});

afterEach(() => {
  vi.useRealTimers();
});

async function household() {
  const context = await setup();
  const owner = await context.signUp("owner");
  const partner = await context.signUp("partner");
  await context.joinHousehold(partner.email, owner.email);
  at("2026-10-20T12:01:00Z"); // A moment after joining: what falls due from now on is theirs too.
  return { ...context, owner, partner };
}

const dentist = { title: "Dentist", date: "2026-10-22", time: "09:30" };
const rent = { title: "Rent", date: "2026-10-24" };
const titles = (list: Inbox) => list.map((each) => each.title).sort();
const recipients = (mail: { sent: Email[] }) => mail.sent.map((each) => each.to).sort();

describe("a Household's Reminders", () => {
  it("appear in everyone's inbox", async () => {
    const { request, sweep, inbox, owner, partner } = await household();
    await request(partner.cookie, "PATCH", "/api/v1/preferences", { appointmentReminderMinutes: [120] });
    await request(owner.cookie, "POST", "/api/v1/due-dates", rent);
    await request(owner.cookie, "POST", "/api/v1/appointments", { ...dentist, reminderMinutes: [120] });

    at("2026-10-22T18:00:00Z");
    await sweep();

    expect(titles(await inbox(owner.cookie))).toEqual(["Dentist", "Rent is due"]);
    expect(titles(await inbox(partner.cookie))).toEqual(["Dentist", "Rent is due"]);
  });

  it("includes a Maintenance Item's, in both inboxes", async () => {
    const { request, sweep, inbox, owner, partner } = await household();
    const vehicle = await request(owner.cookie, "POST", "/api/v1/vehicles", { name: "Blue Civic" });
    await request(partner.cookie, "POST", "/api/v1/maintenance-items", {
      vehicleId: vehicle.id,
      name: "Registration",
      repeat: "fixed_date",
      intervalMonths: 12,
      dueDate: "2026-11-01",
    });

    at("2026-10-20T15:05:00Z");
    await sweep();

    expect(await inbox(owner.cookie)).toHaveLength(1);
    expect(await inbox(partner.cookie)).toHaveLength(1);
  });

  it("keeps read state, and the unread count, per person", async () => {
    const { request, sweep, inbox, unread, owner, partner } = await household();
    await request(owner.cookie, "POST", "/api/v1/due-dates", rent);
    at("2026-10-21T14:05:00Z");
    await sweep();

    const [reminder] = await inbox(owner.cookie);
    await request(owner.cookie, "PATCH", `/api/v1/reminders/${reminder!.id}`, { read: true });

    expect(await unread(owner.cookie)).toEqual({ count: 0 });
    expect(await unread(partner.cookie)).toEqual({ count: 1 });
    expect((await inbox(partner.cookie))[0]!.read).toBe(false);
  });

  it("emails only those who have that source's emails on", async () => {
    const { request, sweep, mail, inbox, owner, partner } = await household();
    await request(partner.cookie, "PATCH", "/api/v1/preferences", { dueDateReminderEmails: false });
    await request(owner.cookie, "POST", "/api/v1/due-dates", rent);

    at("2026-10-21T14:05:00Z");
    await sweep();

    expect(recipients(mail)).toEqual([owner.email]);
    expect(await inbox(partner.cookie)).toHaveLength(1);
  });

  it("emails each person at their own send time and time zone", async () => {
    const { request, sweep, mail, inbox, owner, partner } = await household();
    await request(partner.cookie, "PATCH", "/api/v1/preferences", {
      timeZone: "Asia/Tokyo",
      reminderSendTime: "20:00",
    });
    await request(owner.cookie, "POST", "/api/v1/due-dates", rent); // Reminded 3 days before, on Oct 21.

    at("2026-10-21T12:00:00Z"); // 21:00 in Tokyo; 06:00 in Denver, before the Owner's 08:00.
    await sweep();
    expect(recipients(mail)).toEqual([partner.email]);

    at("2026-10-21T14:05:00Z"); // 08:05 in Denver.
    await sweep();
    expect(recipients(mail)).toEqual([owner.email, partner.email]);
    expect(await inbox(owner.cookie)).toHaveLength(1);
  });

  it("reminds each person at their own Appointment lead time", async () => {
    const { request, sweep, signIn, inbox, owner, partner } = await household();
    await request(owner.cookie, "PATCH", "/api/v1/preferences", { appointmentReminderMinutes: [120] });
    await request(partner.cookie, "PATCH", "/api/v1/preferences", { appointmentReminderMinutes: [1440] });
    await request(owner.cookie, "POST", "/api/v1/appointments", dentist); // 15:30 UTC on Oct 22.

    at("2026-10-21T16:00:00Z"); // A day before: the Partner's.
    await sweep();
    expect(await inbox(partner.cookie)).toHaveLength(1);
    expect(await inbox(owner.cookie)).toEqual([]);

    at("2026-10-22T13:35:00Z"); // 2 hours before: the Owner's.
    await sweep();
    const ownerAgain = await signIn(owner.email);
    expect(await inbox(ownerAgain)).toHaveLength(1);
  });

  it("follows a Partner's lead time when they change it for Appointments they didn't set", async () => {
    const { request, sweep, inbox, owner, partner } = await household();
    await request(owner.cookie, "POST", "/api/v1/appointments", { ...dentist, reminderMinutes: [120] });
    await request(partner.cookie, "PATCH", "/api/v1/preferences", { appointmentReminderMinutes: [60] });

    at("2026-10-22T14:35:00Z"); // An hour before.
    await sweep();

    expect(await inbox(partner.cookie)).toHaveLength(1);
  });

  it("keeps the lead times of whoever chose them when someone else saves the Appointment unchanged", async () => {
    const { request, sweep, inbox, owner, partner } = await household();
    await request(partner.cookie, "PATCH", "/api/v1/preferences", { appointmentReminderMinutes: [60] });
    const appointment = await request(owner.cookie, "POST", "/api/v1/appointments", {
      ...dentist,
      reminderMinutes: [120],
    });
    await request(partner.cookie, "PATCH", `/api/v1/appointments/${appointment.id}`, { reminderMinutes: [120] });

    at("2026-10-22T13:35:00Z");
    await sweep();

    expect(await inbox(owner.cookie)).toHaveLength(1);
    expect(await inbox(partner.cookie)).toEqual([]);
  });

  it("withdraws pending sends for everyone, whoever cancels", async () => {
    const { request, sweep, inbox, mail, owner, partner } = await household();
    const appointment = await request(owner.cookie, "POST", "/api/v1/appointments", {
      ...dentist,
      reminderMinutes: [120],
    });
    await request(partner.cookie, "PATCH", `/api/v1/appointments/${appointment.id}`, { cancelled: true });

    at("2026-10-22T13:35:00Z");
    await sweep();

    expect(await inbox(owner.cookie)).toEqual([]);
    expect(await inbox(partner.cookie)).toEqual([]);
    expect(mail.sent).toEqual([]);
  });

  it("withdraws a Due Date's sends for everyone once its date is marked paid", async () => {
    const { request, sweep, inbox, owner, partner } = await household();
    const dueDate = await request(owner.cookie, "POST", "/api/v1/due-dates", rent);
    await request(partner.cookie, "PUT", `/api/v1/due-dates/${dueDate.id}/paid/2026-10-24`);

    at("2026-10-21T14:05:00Z"); // When its Reminder before the date would be sent.
    await sweep();
    at("2026-10-25T15:00:00Z"); // The day after: an unpaid date's Overdue Reminder would be sent by now.
    await sweep();

    expect(await inbox(owner.cookie)).toEqual([]);
    expect(await inbox(partner.cookie)).toEqual([]);
  });

  it("withdraws an Autopay date's Reminders for everyone once it's marked paid", async () => {
    const { request, sweep, inbox, owner, partner } = await household();
    const dueDate = await request(owner.cookie, "POST", "/api/v1/due-dates", { ...rent, autopay: true });
    await request(partner.cookie, "PUT", `/api/v1/due-dates/${dueDate.id}/paid/2026-10-24`);

    at("2026-10-24T15:00:00Z");
    await sweep();

    expect(await inbox(owner.cookie)).toEqual([]);
    expect(await inbox(partner.cookie)).toEqual([]);
  });

  it("doesn't email a Reminder waiting on a retry once its date is marked paid", async () => {
    const { request, sweep, mail, failEmails, owner, partner } = await household();
    const dueDate = await request(owner.cookie, "POST", "/api/v1/due-dates", rent);
    failEmails(true);
    at("2026-10-21T14:05:00Z");
    await sweep();

    await request(partner.cookie, "PUT", `/api/v1/due-dates/${dueDate.id}/paid/2026-10-24`);
    failEmails(false);
    await sweep();

    expect(mail.sent).toEqual([]);
  });

  it("gives a Partner no send due before they joined, even after the Owner's was rescheduled later", async () => {
    const { signUp, request, sweep, inbox, joinHousehold } = await setup();
    const owner = await signUp("owner");
    const partner = await signUp("partner");
    const water = await request(owner.cookie, "POST", "/api/v1/due-dates", { title: "Water", date: "2026-10-22" });
    at("2026-10-21T14:05:00Z");
    await sweep();

    // Its Overdue Reminder falls due at 14:00 UTC on Oct 23, and no sweep sends it before the Partner joins.
    at("2026-10-23T18:00:00Z");
    await joinHousehold(partner.email, owner.email);
    // Each save catches the Owner's send up to now, after the Partner joined.
    at("2026-10-23T19:00:00Z");
    await request(owner.cookie, "PATCH", `/api/v1/due-dates/${water.id}`, { amountCents: 1000 });
    at("2026-10-23T19:30:00Z");
    await request(owner.cookie, "PATCH", `/api/v1/due-dates/${water.id}`, { amountCents: 2000 });

    at("2026-10-23T20:00:00Z");
    await sweep();

    expect(await inbox(partner.cookie)).toEqual([]);
    expect(titles(await inbox(owner.cookie))).toEqual(["Water is due", "Water is overdue"]);
  });

  it("still sends a Partner a send due after they joined on their own time, though the Owner's was due before", async () => {
    const { signUp, request, sweep, inbox, joinHousehold } = await setup();
    const owner = await signUp("owner");
    const partner = await signUp("partner");
    await request(partner.cookie, "PATCH", "/api/v1/preferences", { reminderSendTime: "20:00" });
    await request(owner.cookie, "POST", "/api/v1/due-dates", { title: "Water", date: "2026-10-24" });
    at("2026-10-21T14:05:00Z"); // The Owner's, at 08:00 in Denver; the Partner's is at 20:00 there, 02:00 UTC next day.
    await sweep();

    at("2026-10-21T20:00:00Z");
    await joinHousehold(partner.email, owner.email);
    at("2026-10-21T20:30:00Z");
    await request(owner.cookie, "POST", "/api/v1/due-dates", { title: "Trash", date: "2026-12-01" });
    await request(owner.cookie, "PATCH", "/api/v1/preferences", { reminderSendTime: "08:00" });

    at("2026-10-22T02:30:00Z");
    await sweep();

    expect(titles(await inbox(partner.cookie))).toEqual(["Water is due"]);
  });

  it("gives a Partner a Reminder of a record added after they joined, though its time had already passed", async () => {
    const { request, sweep, inbox, owner, partner } = await household();
    await request(owner.cookie, "POST", "/api/v1/due-dates", { title: "Water", date: "2026-10-21" }); // 3 days before was Oct 18.

    at("2026-10-20T12:20:00Z");
    await sweep();

    expect(titles(await inbox(partner.cookie))).toEqual(["Water is due"]);
  });

  it("sends each person each Reminder once, however many sweeps run", async () => {
    const { request, sweep, inbox, mail, owner, partner } = await household();
    await request(owner.cookie, "POST", "/api/v1/due-dates", rent);

    at("2026-10-21T14:05:00Z");
    await Promise.all([sweep(), sweep()]);
    await sweep();

    expect(await inbox(owner.cookie)).toHaveLength(1);
    expect(await inbox(partner.cookie)).toHaveLength(1);
    expect(recipients(mail)).toEqual([owner.email, partner.email]);
  });

  it("gives someone removed none of its Reminders and no more of its emails", async () => {
    const { db, request, sweep, inbox, unread, mail, userIdOf, owner, partner } = await household();
    await request(owner.cookie, "POST", "/api/v1/due-dates", rent);
    await request(owner.cookie, "POST", "/api/v1/due-dates", { title: "Water", date: "2026-11-20" });
    at("2026-10-21T14:05:00Z");
    await sweep();
    expect(await inbox(partner.cookie)).toHaveLength(1);

    // Removed, into a Household of their own, as leaving will (#134).
    const [own] = await db.insert(schema.household).values({}).returning({ id: schema.household.id });
    await db
      .update(schema.householdMember)
      .set({ householdId: own!.id, role: "owner" })
      .where(eq(schema.householdMember.userId, await userIdOf(partner.email)));

    expect(await inbox(partner.cookie)).toEqual([]);
    expect(await unread(partner.cookie)).toEqual({ count: 0 });

    mail.sent.length = 0;
    at("2026-11-17T18:00:00Z");
    await sweep();
    expect(recipients(mail)).toEqual([owner.email]);
  });

  it("sends a Partner only what falls due after they joined", async () => {
    const { signUp, request, sweep, inbox, joinHousehold } = await setup();
    const owner = await signUp("owner");
    const partner = await signUp("partner");
    await request(owner.cookie, "POST", "/api/v1/due-dates", { title: "Water", date: "2026-10-22" });
    // Its Reminder was due and sent the day before the Partner joins.
    at("2026-10-21T14:05:00Z");
    await sweep();
    at("2026-10-23T18:00:00Z");
    await joinHousehold(partner.email, owner.email);
    await request(owner.cookie, "PATCH", "/api/v1/preferences", { reminderSendTime: "09:00" });

    at("2026-10-24T18:00:00Z");
    await sweep();

    expect(await inbox(partner.cookie)).toEqual([]);
  });

  it("gives a Partner no Appointment send due before they joined", async () => {
    const { signUp, request, sweep, inbox, joinHousehold } = await setup();
    const owner = await signUp("owner");
    const partner = await signUp("partner");
    await request(partner.cookie, "PATCH", "/api/v1/preferences", { appointmentReminderMinutes: [120] });
    // Its Reminder falls due at 13:30 UTC on Oct 22, and no sweep sends it before the Partner joins.
    const appointment = await request(owner.cookie, "POST", "/api/v1/appointments", {
      ...dentist,
      reminderMinutes: [120],
    });
    at("2026-10-22T14:00:00Z");
    await joinHousehold(partner.email, owner.email);
    at("2026-10-22T14:30:00Z");
    await request(owner.cookie, "PATCH", `/api/v1/appointments/${appointment.id}`, { location: "Main St" });

    at("2026-10-22T15:00:00Z");
    await sweep();

    expect(await inbox(partner.cookie)).toEqual([]);
    expect(titles(await inbox(owner.cookie))).toEqual(["Dentist"]);
  });

  it("gives a Partner no Maintenance Item send a reading made due before they joined", async () => {
    const { signUp, request, sweep, inbox, joinHousehold } = await setup();
    const owner = await signUp("owner");
    const partner = await signUp("partner");
    const vehicle = await request(owner.cookie, "POST", "/api/v1/vehicles", { name: "Blue Civic" });
    await request(owner.cookie, "POST", "/api/v1/maintenance-items", {
      vehicleId: vehicle.id,
      name: "Oil change",
      intervalMonths: 6,
      intervalMiles: 5_000,
      lastDoneDate: "2026-06-01",
      lastDoneMileage: 40_000,
    });
    // This reading puts it within the Due Soon window, due at once, and no sweep sends it before the Partner joins.
    await request(owner.cookie, "POST", "/api/v1/mileage-readings", {
      vehicleId: vehicle.id,
      date: "2026-10-19",
      mileage: 44_600,
    });
    at("2026-10-20T12:30:00Z");
    await joinHousehold(partner.email, owner.email);
    at("2026-10-20T13:00:00Z");
    await request(owner.cookie, "POST", "/api/v1/mileage-readings", {
      vehicleId: vehicle.id,
      date: "2026-10-20",
      mileage: 44_650,
    });

    at("2026-10-20T13:30:00Z");
    await sweep();

    expect(await inbox(partner.cookie)).toEqual([]);
    expect(titles(await inbox(owner.cookie))).toEqual(["Oil change is due soon"]);
  });

  it("works as before for one person", async () => {
    const context = await setup();
    const { request, sweep, inbox, mail, signUp } = context;
    const owner = await signUp("owner");
    await request(owner.cookie, "POST", "/api/v1/due-dates", rent);

    at("2026-10-21T14:05:00Z");
    await sweep();

    expect(await inbox(owner.cookie)).toHaveLength(1);
    expect(recipients(mail)).toEqual([owner.email]);
  });
});

describe("Reminders after the Owner hands over", () => {
  async function handOver(
    { request, userIdOf }: Awaited<ReturnType<typeof setup>>,
    from: { cookie: string },
    toEmail: string,
  ) {
    await request(from.cookie, "POST", `/api/v1/household/partners/${await userIdOf(toEmail)}/make-owner`);
  }

  it("gives the new Owner no send due before they joined", async () => {
    const context = await setup();
    const { signUp, request, sweep, inbox, joinHousehold } = context;
    const owner = await signUp("owner");
    const partner = await signUp("partner");
    const water = await request(owner.cookie, "POST", "/api/v1/due-dates", { title: "Water", date: "2026-10-22" });
    at("2026-10-21T14:05:00Z");
    await sweep();

    // Its Overdue Reminder falls due at 14:00 UTC on Oct 23, and no sweep sends it before the Partner joins.
    at("2026-10-23T18:00:00Z");
    await joinHousehold(partner.email, owner.email);
    at("2026-10-23T18:30:00Z");
    await handOver(context, owner, partner.email);
    // A save catches everyone's sends up to now.
    await request(partner.cookie, "PATCH", `/api/v1/due-dates/${water.id}`, { amountCents: 1000 });

    at("2026-10-23T20:00:00Z");
    await sweep();

    expect(await inbox(partner.cookie)).toEqual([]);
    expect(titles(await inbox(owner.cookie))).toEqual(["Water is due", "Water is overdue"]);
  });

  it("still gives the old Owner a send due before the new one joined", async () => {
    const context = await setup();
    const { signUp, request, sweep, inbox, joinHousehold } = context;
    const owner = await signUp("owner");
    const partner = await signUp("partner");
    // Its Reminder falls due at 14:00 UTC on Oct 21, and no sweep sends it before the handover.
    const water = await request(owner.cookie, "POST", "/api/v1/due-dates", { title: "Water", date: "2026-10-24" });

    at("2026-10-21T18:00:00Z");
    await joinHousehold(partner.email, owner.email);
    at("2026-10-21T18:30:00Z");
    await handOver(context, owner, partner.email);
    await request(partner.cookie, "PATCH", `/api/v1/due-dates/${water.id}`, { amountCents: 1000 });

    at("2026-10-21T20:00:00Z");
    await sweep();

    expect(titles(await inbox(owner.cookie))).toEqual(["Water is due"]);
    expect(await inbox(partner.cookie)).toEqual([]);
  });

  it("gives an old Owner whose Household was a copy nothing due before it was copied", async () => {
    const context = await setup();
    const { signUp, request, sweep, inbox, joinHousehold } = context;
    const owner = await signUp("owner");
    const leaver = await signUp("leaver");
    const partner = await signUp("partner");
    await joinHousehold(leaver.email, owner.email);
    // Its Reminder falls due at 14:00 UTC on Oct 21, and no sweep sends it before the copy is made.
    await request(owner.cookie, "POST", "/api/v1/due-dates", { title: "Water", date: "2026-10-24" });

    at("2026-10-21T18:00:00Z");
    await request(leaver.cookie, "POST", "/api/v1/household/leave");
    at("2026-10-21T18:10:00Z");
    await joinHousehold(partner.email, leaver.email);
    await handOver(context, leaver, partner.email);
    const [copy] = (await request(partner.cookie, "GET", "/api/v1/due-dates")) as unknown as { id: string }[];
    await request(partner.cookie, "PATCH", `/api/v1/due-dates/${copy!.id}`, { amountCents: 1000 });

    at("2026-10-21T20:00:00Z");
    await sweep();

    expect(await inbox(leaver.cookie)).toEqual([]);
    expect(await inbox(partner.cookie)).toEqual([]);
  });
});

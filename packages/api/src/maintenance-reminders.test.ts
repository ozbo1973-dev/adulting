import { createTestDb } from "@adulting/database/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Email, SendEmailOptions } from "./email";
import type { ReminderMailer } from "./reminder-email";
import { sweepReminders } from "./reminders";
import { cookiesFrom, linkIn, origin, post, testSecret, unsentInviteMail } from "./test-helpers";

async function setup() {
  const db = await createTestDb();
  const outbox: Email[] = [];
  const auth = createAuth({
    db,
    baseURL: origin,
    secret: testSecret,
    sendEmail: async (email) => {
      outbox.push(email);
    },
  });
  const app = createApp({ getDb: () => db, getAuth: () => auth, getInviteMail: unsentInviteMail });
  // Reminder emails as Resend would take them: one per idempotency key. While `failing`, every send throws.
  const mail = { sent: [] as (Email & SendEmailOptions)[], failing: false };
  const mailer: ReminderMailer = {
    appUrl: origin,
    sendEmail: async (email, options) => {
      if (mail.failing) throw new Error("Resend is down");
      if (!mail.sent.some((each) => each.idempotencyKey === options.idempotencyKey)) mail.sent.push({ ...email, ...options });
      return "sent";
    },
  };
  const sweep = () => sweepReminders(db, mailer);

  const password = "correct horse battery";

  /** Signs in afresh, as a test that runs weeks on outlasts a session. */
  async function signIn(email: string) {
    return cookiesFrom(await post(app, "/api/auth/sign-in/email", { email, password }));
  }

  /** Signs up and verifies a user in Denver, returning their session cookie. */
  async function signUp(name: string, email: string) {
    await post(app, "/api/auth/sign-up/email", { name, email, password });
    await app.request(linkIn(outbox.at(-1)));
    const cookie = await signIn(email);
    await send(app, "PATCH", "/api/v1/preferences", cookie, { timeZone: "America/Denver" });
    return cookie;
  }

  /** The user's Reminders, latest first. */
  async function reminders(email: string) {
    return (await app.request("/api/v1/reminders", { headers: { cookie: await signIn(email) } })).json();
  }

  return { app, signUp, signIn, reminders, sweep, mail };
}

type App = Awaited<ReturnType<typeof setup>>["app"];

async function send(app: App, method: string, path: string, cookie: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: { "content-type": "application/json", origin, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  expect(res.status).toBeLessThan(300);
  return res.status === 204 ? undefined : ((await res.json()) as { id: string });
}

async function addVehicle(app: App, cookie: string, name = "Blue Civic") {
  return (await send(app, "POST", "/api/v1/vehicles", cookie, { name }))!;
}

async function addItem(app: App, cookie: string, body: Record<string, unknown>) {
  return (await send(app, "POST", "/api/v1/maintenance-items", cookie, body))!;
}

function at(instant: string) {
  vi.setSystemTime(new Date(instant));
}

// Now is 2026-10-20 06:00 in Denver (12:00 UTC). 08:00 in Denver is 14:00 UTC until 2026-11-01, 15:00 UTC after.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2026-10-20T12:00:00Z");
});

afterEach(() => {
  vi.useRealTimers();
});

/** A registration renewal falling due on 2026-12-10: Due Soon from 2026-11-10, Overdue from 2026-12-11. */
const registration = { name: "Registration", repeat: "fixed_date", intervalMonths: 12, dueDate: "2026-12-10" };

/** An oil change last done at 40,000 miles on 2026-06-01: due on 2026-12-01 or at 45,000 miles. */
const oilChange = {
  name: "Oil change",
  intervalMonths: 6,
  intervalMiles: 5_000,
  lastDoneDate: "2026-06-01",
  lastDoneMileage: 40_000,
};

const avery = "avery@example.com";

describe("Maintenance Item Reminders", () => {
  it("are sent at 08:00 in the user's time zone when the item becomes Due Soon and then Overdue, once each", async () => {
    const { app, signUp, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const vehicle = await addVehicle(app, cookie);
    await addItem(app, cookie, { vehicleId: vehicle.id, ...registration });

    at("2026-11-10T14:59:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });
    at("2026-11-10T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(await reminders(avery)).toEqual([
      {
        id: expect.any(String),
        title: "Registration is due soon",
        body: "Blue Civic: due Dec 10, 2026",
        sentAt: "2026-11-10T15:05:00.000Z",
        read: false,
        dueStatus: "due_soon",
      },
    ]);

    at("2026-12-11T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    // The dashboard keeps showing it as Overdue; no Reminder repeats.
    at("2027-01-11T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });
    expect(await reminders(avery)).toMatchObject([
      { title: "Registration is overdue", body: "Blue Civic: was due Dec 10, 2026", dueStatus: "overdue" },
      { title: "Registration is due soon" },
    ]);
  });

  it("show whether their item is Due Soon or Overdue now, not when they were sent", async () => {
    const { app, signUp, signIn, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const vehicle = await addVehicle(app, cookie);
    const item = await addItem(app, cookie, { vehicleId: vehicle.id, ...registration });

    at("2026-11-10T15:05:00Z");
    await sweep();
    at("2026-12-11T15:05:00Z");
    await sweep();
    expect(await reminders(avery)).toMatchObject([
      { title: "Registration is overdue", dueStatus: "overdue" },
      { title: "Registration is due soon", dueStatus: "overdue" },
    ]);

    // Renewed: due next on 2027-12-10, so neither is due.
    await send(app, "PATCH", `/api/v1/maintenance-items/${item.id}`, await signIn(avery), { dueDate: "2027-12-10" });
    expect(await reminders(avery)).toMatchObject([
      { title: "Registration is overdue", dueStatus: null },
      { title: "Registration is due soon", dueStatus: null },
    ]);
  });

  it("show no status once their Vehicle is archived or their item deleted", async () => {
    const { app, signUp, signIn, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const vehicle = await addVehicle(app, cookie);
    const item = await addItem(app, cookie, { vehicleId: vehicle.id, ...registration });
    at("2026-11-10T15:05:00Z");
    await sweep();

    const fresh = await signIn(avery);
    const reminders = async () => (await app.request("/api/v1/reminders", { headers: { cookie: fresh } })).json();
    await send(app, "PATCH", `/api/v1/vehicles/${vehicle.id}`, fresh, { archived: true });
    expect(await reminders()).toMatchObject([{ title: "Registration is due soon", dueStatus: null }]);
    await send(app, "PATCH", `/api/v1/vehicles/${vehicle.id}`, fresh, { archived: false });
    expect(await reminders()).toMatchObject([{ title: "Registration is due soon", dueStatus: "due_soon" }]);
    await send(app, "DELETE", `/api/v1/maintenance-items/${item.id}`, fresh);
    expect(await reminders()).toMatchObject([{ title: "Registration is due soon", dueStatus: null }]);
  });

  it("are sent once however often the item is saved", async () => {
    const { app, signUp, signIn, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const vehicle = await addVehicle(app, cookie);
    const item = await addItem(app, cookie, { vehicleId: vehicle.id, ...registration });

    at("2026-11-10T15:05:00Z");
    await sweep();
    const fresh = await signIn(avery);
    await send(app, "PATCH", `/api/v1/maintenance-items/${item.id}`, fresh, { name: "Registration renewal" });
    await send(app, "PATCH", `/api/v1/maintenance-items/${item.id}`, fresh, { intervalMonths: 12 });
    expect(await sweep()).toMatchObject({ sent: 0 });

    expect(await reminders(avery)).toHaveLength(1);
  });

  it("are sent at once for an item added already Due Soon, and only Overdue for one added Overdue", async () => {
    const { app, signUp, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const vehicle = await addVehicle(app, cookie);
    await addItem(app, cookie, { vehicleId: vehicle.id, ...registration, name: "Soon", dueDate: "2026-11-01" });
    await addItem(app, cookie, { vehicleId: vehicle.id, ...registration, name: "Late", dueDate: "2026-10-01" });

    expect(await sweep()).toMatchObject({ sent: 2 });
    const sent = (await reminders(avery)) as { title: string }[];
    expect(sent.map((reminder) => reminder.title).sort()).toEqual(["Late is overdue", "Soon is due soon"]);
  });

  it("go by mileage only when a new Mileage Reading is entered, then are sent at once", async () => {
    const { app, signUp, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const vehicle = await addVehicle(app, cookie);
    const item = await addItem(app, cookie, { vehicleId: vehicle.id, ...oilChange });
    await send(app, "POST", "/api/v1/mileage-readings", cookie, { vehicleId: vehicle.id, date: "2026-10-01", mileage: 44_000 });
    expect(await sweep()).toMatchObject({ sent: 0 });

    await send(app, "POST", "/api/v1/mileage-readings", cookie, { vehicleId: vehicle.id, date: "2026-10-19", mileage: 44_600 });
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(await reminders(avery)).toMatchObject([
      { title: "Oil change is due soon", body: "Blue Civic: due Dec 1, 2026 or at 45,000 mi" },
    ]);

    // A due mileage set below the reading makes it Overdue, but only once a new reading says so.
    await send(app, "PATCH", `/api/v1/maintenance-items/${item.id}`, cookie, { dueMileage: 44_500 });
    expect(await sweep()).toMatchObject({ sent: 0 });
    await send(app, "POST", "/api/v1/mileage-readings", cookie, { vehicleId: vehicle.id, date: "2026-10-20", mileage: 44_650 });
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(await reminders(avery)).toMatchObject([{ title: "Oil change is overdue" }, { title: "Oil change is due soon" }]);
  });

  it("made due by a reading are taken back when it's corrected or deleted before the next sweep", async () => {
    const { app, signUp, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const vehicle = await addVehicle(app, cookie);
    await addItem(app, cookie, { vehicleId: vehicle.id, ...oilChange });
    // A typo: 46,000 for 41,600 makes the oil change Overdue, until it's put right.
    const typo = await send(app, "POST", "/api/v1/mileage-readings", cookie, {
      vehicleId: vehicle.id,
      date: "2026-10-19",
      mileage: 46_000,
    });
    await send(app, "PATCH", `/api/v1/mileage-readings/${typo!.id}`, cookie, { mileage: 41_600 });
    const record = await send(app, "POST", "/api/v1/service-records", cookie, {
      vehicleId: vehicle.id,
      date: "2026-10-20",
      mileage: 44_700,
      maintenanceItemIds: [],
    });
    await send(app, "PATCH", `/api/v1/service-records/${record!.id}`, cookie, { mileage: 41_700 });
    const another = await send(app, "POST", "/api/v1/mileage-readings", cookie, {
      vehicleId: vehicle.id,
      // On the record's date the higher counts, so this is the latest mileage until it's deleted.
      date: "2026-10-20",
      mileage: 45_500,
    });
    await send(app, "DELETE", `/api/v1/mileage-readings/${another!.id}`, cookie);

    expect(await sweep()).toMatchObject({ sent: 0 });
    expect(await reminders(avery)).toEqual([]);
  });

  it("start a new cycle when the item is completed, with a Service Record's mileage as a new reading", async () => {
    const { app, signUp, signIn, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const vehicle = await addVehicle(app, cookie);
    const oil = await addItem(app, cookie, { vehicleId: vehicle.id, ...oilChange });
    await addItem(app, cookie, {
      vehicleId: vehicle.id,
      name: "Tire rotation",
      intervalMiles: 5_000,
      lastDoneDate: "2026-06-01",
      lastDoneMileage: 39_800,
    });
    at("2026-11-01T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });

    // Done at 44,900 miles: the oil change is due again on 2027-05-01 or at 49,900, and the rotation, due at 44,800,
    // is Overdue.
    await send(app, "POST", "/api/v1/service-records", await signIn(avery), {
      vehicleId: vehicle.id,
      date: "2026-11-01",
      mileage: 44_900,
      maintenanceItemIds: [oil.id],
    });
    expect(await sweep()).toMatchObject({ sent: 1 });
    // The old cycle's Overdue isn't sent; the new one's Due Soon is, when its window opens (08:00 MDT is 14:00 UTC).
    at("2026-12-02T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });
    at("2027-04-01T14:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });

    expect(await reminders(avery)).toMatchObject([
      { title: "Oil change is due soon", body: "Blue Civic: due May 1, 2027 or at 49,900 mi" },
      { title: "Tire rotation is overdue", body: "Blue Civic: was due at 44,800 mi" },
      { title: "Oil change is due soon", body: "Blue Civic: due Dec 1, 2026 or at 45,000 mi" },
    ]);
  });

  it("stop when the Vehicle is archived, and start again once it's restored", async () => {
    const { app, signUp, signIn, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const vehicle = await addVehicle(app, cookie);
    await addItem(app, cookie, { vehicleId: vehicle.id, ...registration });
    await send(app, "PATCH", `/api/v1/vehicles/${vehicle.id}`, cookie, { archived: true });

    at("2026-11-10T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });
    const fresh = await signIn(avery);
    // Not even a reading on an archived Vehicle sends one.
    await send(app, "POST", "/api/v1/mileage-readings", fresh, { vehicleId: vehicle.id, date: "2026-11-10", mileage: 50_000 });
    expect(await sweep()).toMatchObject({ sent: 0 });

    await send(app, "PATCH", `/api/v1/vehicles/${vehicle.id}`, fresh, { archived: false });
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(await reminders(avery)).toMatchObject([{ title: "Registration is due soon" }]);
  });

  it("follow the user's send time, time zone and due-soon days", async () => {
    const { app, signUp, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const vehicle = await addVehicle(app, cookie);
    await addItem(app, cookie, { vehicleId: vehicle.id, ...registration });
    // 14 days before 2026-12-10 is 2026-11-26, and 06:30 in London is 06:30 UTC then.
    await send(app, "PATCH", "/api/v1/preferences", cookie, {
      reminderSendTime: "06:30",
      timeZone: "Europe/London",
      dueSoonDays: 14,
    });

    at("2026-11-10T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });
    at("2026-11-26T06:29:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });
    at("2026-11-26T06:35:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(await reminders(avery)).toMatchObject([{ title: "Registration is due soon" }]);
  });

  it("are emailed with a link to the item, unless the user turned them off", async () => {
    const { app, signUp, signIn, sweep, mail } = await setup();
    const cookie = await signUp("Avery", avery);
    const vehicle = await addVehicle(app, cookie);
    const item = await addItem(app, cookie, { vehicleId: vehicle.id, ...registration });

    at("2026-11-10T15:05:00Z");
    expect(await sweep()).toEqual({ sent: 1, emailed: 1 });
    expect(mail.sent).toMatchObject([
      {
        to: avery,
        subject: "Reminder: Registration is due soon",
        text: expect.stringContaining(`${origin}/vehicles/${vehicle.id}#maintenance-item-${item.id}`),
      },
    ]);

    await send(app, "PATCH", "/api/v1/preferences", await signIn(avery), { maintenanceReminderEmails: false });
    at("2026-12-11T15:05:00Z");
    expect(await sweep()).toEqual({ sent: 1, emailed: 0 });
    expect(mail.sent).toHaveLength(1);
  });

  it("aren't emailed once the item has a new due point by the time the email is retried", async () => {
    const { app, signUp, sweep, mail } = await setup();
    const cookie = await signUp("Avery", avery);
    const vehicle = await addVehicle(app, cookie);
    const item = await addItem(app, cookie, { vehicleId: vehicle.id, ...registration, dueDate: "2026-11-01" });
    mail.failing = true;
    expect(await sweep()).toEqual({ sent: 1, emailed: 0 });

    await send(app, "PATCH", `/api/v1/maintenance-items/${item.id}`, cookie, { dueDate: "2027-11-01" });
    mail.failing = false;
    expect(await sweep()).toEqual({ sent: 0, emailed: 0 });
    expect(mail.sent).toEqual([]);
  });
});

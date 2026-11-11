import { schema } from "@adulting/database";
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

  // Reminder emails as Resend would take them, one per idempotency key; while `failing`, every send throws.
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

  /** Signs up and verifies a user in Denver, or with no preferences saved at all, returning their session cookie. */
  async function signUp(name: string, email: string, { savePreferences = true } = {}) {
    const password = "correct horse battery";
    await post(app, "/api/auth/sign-up/email", { name, email, password });
    await app.request(linkIn(outbox.at(-1)));
    const cookie = cookiesFrom(await post(app, "/api/auth/sign-in/email", { email, password }));
    if (savePreferences) await send(app, "PATCH", "/api/v1/preferences", cookie, { timeZone: "America/Denver" });
    return cookie;
  }

  return { app, db, signUp, sweep, mail };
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

async function reminders(app: App, cookie: string) {
  return (await app.request("/api/v1/reminders", { headers: { origin, cookie } })).json();
}

function at(instant: string) {
  vi.setSystemTime(new Date(instant));
}

// Now is 2026-10-20 06:00 in Denver (12:00 UTC).
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2026-10-20T12:00:00Z");
});

afterEach(() => {
  vi.useRealTimers();
});

/** A Reminder Source, as the user sees it: a record to add, whose one Reminder is due at `due`. */
type Source = {
  name: string;
  /** Adds the record, returning where its emails link to and a change after which it no longer calls for the Reminder. */
  add: (app: App, cookie: string) => Promise<{ link: string; withdraw: () => Promise<unknown> }>;
  due: string;
  /** The preference that turns its emails off. */
  emailsOff: Record<string, boolean>;
  /** How its emails name it, in how to turn them off. */
  kind: string;
};

const sources: Source[] = [
  {
    name: "Appointment",
    // A dentist cleaning at 09:30 in Denver on 2026-10-22 (15:30 UTC), reminded 2 hours before.
    add: async (app, cookie) => {
      const body = { title: "Dentist cleaning", date: "2026-10-22", time: "09:30", reminderMinutes: [120] };
      const { id } = (await send(app, "POST", "/api/v1/appointments", cookie, body))!;
      return {
        link: `/appointments#appointment-${id}`,
        withdraw: () => send(app, "PATCH", `/api/v1/appointments/${id}`, cookie, { cancelled: true }),
      };
    },
    due: "2026-10-22T13:31:00Z",
    emailsOff: { appointmentReminderEmails: false },
    kind: "Appointment",
  },
  {
    name: "Maintenance Item",
    // A registration due 2026-11-01, so already Due Soon.
    add: async (app, cookie) => {
      const vehicle = (await send(app, "POST", "/api/v1/vehicles", cookie, { name: "Blue Civic" }))!;
      const body = { vehicleId: vehicle.id, name: "Registration", repeat: "fixed_date", intervalMonths: 12, dueDate: "2026-11-01" };
      const { id } = (await send(app, "POST", "/api/v1/maintenance-items", cookie, body))!;
      return {
        link: `/vehicles/${vehicle.id}#maintenance-item-${id}`,
        withdraw: () => send(app, "PATCH", `/api/v1/maintenance-items/${id}`, cookie, { dueDate: "2027-11-01" }),
      };
    },
    due: "2026-10-20T15:05:00Z",
    emailsOff: { maintenanceReminderEmails: false },
    kind: "Maintenance item",
  },
  {
    name: "Due Date",
    // Water on 2026-10-24, reminded at 08:00 in Denver 3 days before (14:00 UTC).
    add: async (app, cookie) => {
      const { id } = (await send(app, "POST", "/api/v1/due-dates", cookie, { title: "Water", date: "2026-10-24" }))!;
      return {
        link: `/finance/due-dates#due-date-${id}`,
        withdraw: () => send(app, "PATCH", `/api/v1/due-dates/${id}`, cookie, { date: "2026-11-20" }),
      };
    },
    due: "2026-10-21T14:05:00Z",
    emailsOff: { dueDateReminderEmails: false },
    kind: "Due date",
  },
];

describe.each(sources)("A Reminder of a $name", ({ add, due, emailsOff, kind }) => {
  it("is sent in the app and by email, linking back to its record", async () => {
    const { app, signUp, sweep, mail } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const { link } = await add(app, cookie);

    at(due);
    expect(await sweep()).toEqual({ sent: 1, emailed: 1 });

    expect(await reminders(app, cookie)).toHaveLength(1);
    expect(mail.sent).toMatchObject([{ to: "avery@example.com" }]);
    expect(mail.sent[0]!.text).toContain(`See it in Adulting: ${origin}${link}`);
    expect(mail.sent[0]!.text).toContain(`${kind} reminder emails can be turned off in Settings`);
  });

  it("isn't emailed once its record no longer calls for it by the time the email is retried", async () => {
    const { app, signUp, sweep, mail } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const { withdraw } = await add(app, cookie);
    mail.failing = true;
    at(due);
    expect(await sweep()).toEqual({ sent: 1, emailed: 0 });

    await withdraw();
    mail.failing = false;
    expect(await sweep()).toEqual({ sent: 0, emailed: 0 });
    expect(mail.sent).toEqual([]);
  });

  it("isn't emailed once the user turns its emails off, though it's still sent in the app", async () => {
    const { app, signUp, sweep, mail } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    await add(app, cookie);
    await send(app, "PATCH", "/api/v1/preferences", cookie, emailsOff);

    at(due);
    expect(await sweep()).toEqual({ sent: 1, emailed: 0 });
    expect(await reminders(app, cookie)).toHaveLength(1);
    expect(mail.sent).toEqual([]);
  });
});

it("A Reminder is emailed to a user who has never saved their preferences, as emails are on by default", async () => {
  const { app, signUp, sweep, mail } = await setup();
  const cookie = await signUp("Avery", "avery@example.com", { savePreferences: false });
  const body = { title: "Dentist cleaning", date: "2026-10-22", time: "09:30", reminderMinutes: [120] };
  await send(app, "POST", "/api/v1/appointments", cookie, body);

  at("2026-10-22T13:31:00Z");
  expect(await sweep()).toEqual({ sent: 1, emailed: 1 });
  expect(mail.sent).toMatchObject([{ subject: "Reminder: Dentist cleaning" }]);
});

describe("A Reminder of an Appointment moved while a sweep has its send claimed", () => {
  it("isn't sent in the app for the old time", async () => {
    const { app, db, signUp, sweep } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const body = { title: "Dentist cleaning", date: "2026-10-22", time: "09:30", reminderMinutes: [120] };
    const { id } = (await send(app, "POST", "/api/v1/appointments", cookie, body))!;
    await send(app, "PATCH", `/api/v1/appointments/${id}`, cookie, { date: "2026-10-29" });

    // The move can't drop a send a sweep has claimed, so its send for the old time is still there for that sweep.
    const [member] = await db
      .select({ userId: schema.householdMember.userId, householdId: schema.householdMember.householdId })
      .from(schema.householdMember);
    const startsAt = Date.parse("2026-10-22T15:30:00Z");
    await db.insert(schema.reminderDelivery).values({
      userId: member!.userId,
      householdId: member!.householdId,
      appointmentId: id,
      deliveryKey: `appointment:${id}:${startsAt}:120`,
      sendAt: new Date(startsAt - 120 * 60_000),
    });

    at("2026-10-22T13:31:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });
    expect(await reminders(app, cookie)).toEqual([]);
  });
});

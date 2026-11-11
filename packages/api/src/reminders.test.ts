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

  // Reminder emails as Resend would take them: one per idempotency key, as a retry with the same key sends nothing.
  // While `failing`, every send throws, as when Resend is down; while `printing`, each is only printed, as without a
  // Resend key.
  const mail = { sent: [] as (Email & SendEmailOptions)[], attempts: 0, failing: false, printing: false };
  const mailer: ReminderMailer = {
    appUrl: origin,
    sendEmail: async (email, options) => {
      mail.attempts += 1;
      if (mail.failing) throw new Error("Resend is down");
      if (mail.printing) return "printed";
      if (!mail.sent.some((each) => each.idempotencyKey === options.idempotencyKey)) mail.sent.push({ ...email, ...options });
      return "sent";
    },
  };
  const sweep = () => sweepReminders(db, mailer);

  /** Signs up and verifies a user in Denver, returning their session cookie. */
  async function signUp(name: string, email: string) {
    const password = "correct horse battery";
    await post(app, "/api/auth/sign-up/email", { name, email, password });
    await app.request(linkIn(outbox.at(-1)));
    const cookie = cookiesFrom(await post(app, "/api/auth/sign-in/email", { email, password }));
    await send(app, "PATCH", "/api/v1/preferences", cookie, { timeZone: "America/Denver" });
    return cookie;
  }

  return { app, db, signUp, sweep, mail };
}

type App = Awaited<ReturnType<typeof setup>>["app"];

function send(app: App, method: string, path: string, cookie: string, body?: unknown) {
  return app.request(path, {
    method,
    headers: { "content-type": "application/json", origin, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function addAppointment(app: App, cookie: string, body: Record<string, unknown>) {
  const res = await send(app, "POST", "/api/v1/appointments", cookie, body);
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; reminderMinutes: number[] };
}

async function reminders(app: App, cookie: string) {
  return (await send(app, "GET", "/api/v1/reminders", cookie)).json();
}

async function unreadCount(app: App, cookie: string) {
  return (await (await send(app, "GET", "/api/v1/reminders/unread-count", cookie)).json()) as { count: number };
}

function at(instant: string) {
  vi.setSystemTime(new Date(instant));
}

// A dentist cleaning at 09:30 in Denver on Thursday 2026-10-22 (15:30 UTC): by default, Reminders at 15:30 UTC on
// the Wednesday and 13:30 UTC on the day.
const dentist = { title: "Dentist cleaning", date: "2026-10-22", time: "09:30", location: "Elm Street Dental" };

// Now is 2026-10-20 06:00 in Denver (12:00 UTC).
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2026-10-20T12:00:00Z");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Appointment Reminders", () => {
  it("are sent in the app 1 day and 2 hours before by default, each by the first sweep after it's due", async () => {
    const { app, signUp, sweep } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const appointment = await addAppointment(app, cookie, dentist);
    expect(appointment.reminderMinutes).toEqual([1440, 120]);

    at("2026-10-21T15:29:00Z");
    await sweep();
    expect(await reminders(app, cookie)).toEqual([]);

    at("2026-10-21T15:40:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(await reminders(app, cookie)).toEqual([
      {
        id: expect.any(String),
        title: "Dentist cleaning",
        body: "Thu, Oct 22, 2026, 9:30 AM at Elm Street Dental",
        sentAt: "2026-10-21T15:40:00.000Z",
        read: false,
        dueStatus: null,
      },
    ]);

    at("2026-10-22T13:31:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(await reminders(app, cookie)).toHaveLength(2);
    expect(await unreadCount(app, cookie)).toEqual({ count: 2 });
  });

  it("are sent once however often the Appointment is saved", async () => {
    const { app, signUp, sweep } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const { id } = await addAppointment(app, cookie, dentist);
    await send(app, "PATCH", `/api/v1/appointments/${id}`, cookie, { notes: "Bring the insurance card" });
    await send(app, "PATCH", `/api/v1/appointments/${id}`, cookie, { date: dentist.date, time: dentist.time });

    at("2026-10-22T13:31:00Z");
    expect(await sweep()).toMatchObject({ sent: 2 });
    await send(app, "PATCH", `/api/v1/appointments/${id}`, cookie, { location: "Elm St Dental, Suite 2" });
    expect(await sweep()).toMatchObject({ sent: 0 });

    expect(await reminders(app, cookie)).toHaveLength(2);
  });

  it("follow the Appointment when it moves, so one already sent for the old time is sent again for the new", async () => {
    const { app, signUp, sweep } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const { id } = await addAppointment(app, cookie, dentist);
    at("2026-10-21T15:40:00Z");
    await sweep();

    // A week later: 09:30 on 2026-10-29 in Denver is 15:30 UTC.
    await send(app, "PATCH", `/api/v1/appointments/${id}`, cookie, { date: "2026-10-29" });
    at("2026-10-22T13:31:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });
    at("2026-10-28T15:31:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });

    expect(await reminders(app, cookie)).toMatchObject([
      { body: "Thu, Oct 29, 2026, 9:30 AM at Elm Street Dental" },
      { body: "Thu, Oct 22, 2026, 9:30 AM at Elm Street Dental" },
    ]);
  });

  it("can be changed or removed on each Appointment", async () => {
    const { app, signUp, sweep } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const changed = await addAppointment(app, cookie, { ...dentist, reminderMinutes: [30, 2880] });
    const none = await addAppointment(app, cookie, { ...dentist, title: "Haircut", reminderMinutes: [] });
    expect(changed.reminderMinutes).toEqual([2880, 30]);
    expect(none.reminderMinutes).toEqual([]);

    // The day before, when the default would have sent: only the one 2 days before has.
    at("2026-10-21T15:40:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    const patched = await send(app, "PATCH", `/api/v1/appointments/${changed.id}`, cookie, { reminderMinutes: [] });
    expect(await patched.json()).toMatchObject({ reminderMinutes: [] });
    at("2026-10-22T15:01:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });

    expect(await reminders(app, cookie)).toMatchObject([{ title: "Dentist cleaning" }]);
  });

  it("aren't sent for an Appointment cancelled, marked done or deleted, and are again once it's restored", async () => {
    const { app, signUp, sweep } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const cancelled = await addAppointment(app, cookie, { ...dentist, title: "Cancelled" });
    const done = await addAppointment(app, cookie, { ...dentist, title: "Done" });
    const deleted = await addAppointment(app, cookie, { ...dentist, title: "Deleted" });
    const restored = await addAppointment(app, cookie, { ...dentist, title: "Restored" });
    await send(app, "PATCH", `/api/v1/appointments/${cancelled.id}`, cookie, { cancelled: true });
    await send(app, "PATCH", `/api/v1/appointments/${done.id}`, cookie, { done: true });
    expect((await send(app, "DELETE", `/api/v1/appointments/${deleted.id}`, cookie)).status).toBe(204);
    await send(app, "PATCH", `/api/v1/appointments/${restored.id}`, cookie, { cancelled: true });
    await send(app, "PATCH", `/api/v1/appointments/${restored.id}`, cookie, { cancelled: false });

    at("2026-10-22T13:31:00Z");
    await sweep();

    expect(await reminders(app, cookie)).toMatchObject([{ title: "Restored" }, { title: "Restored" }]);
  });

  it("aren't sent when their time has passed by the time the Appointment is added", async () => {
    const { app, signUp, sweep } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    // 3 hours from now, so 2 hours before is still to come but 1 day before has passed.
    await addAppointment(app, cookie, { ...dentist, date: "2026-10-20", time: "09:00" });

    at("2026-10-20T13:01:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
  });

  it("follow the user's defaults, which new Appointments take and existing ones keep", async () => {
    const { app, signUp, sweep } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const before = await addAppointment(app, cookie, dentist);
    const saved = await send(app, "PATCH", "/api/v1/preferences", cookie, { appointmentReminderMinutes: [60, 10080] });
    expect(await saved.json()).toMatchObject({ appointmentReminderMinutes: [10080, 60] });
    const after = await addAppointment(app, cookie, { ...dentist, title: "Haircut" });
    const off = await send(app, "PATCH", "/api/v1/preferences", cookie, { appointmentReminderMinutes: [] });
    expect(await off.json()).toMatchObject({ appointmentReminderMinutes: [] });
    const none = await addAppointment(app, cookie, { ...dentist, title: "Eye exam" });

    expect(before.reminderMinutes).toEqual([1440, 120]);
    expect(after.reminderMinutes).toEqual([10080, 60]);
    expect(none.reminderMinutes).toEqual([]);
    at("2026-10-22T14:31:00Z");
    expect(await sweep()).toMatchObject({ sent: 3 });
    // One sweep sends them in the order they were due, and the inbox lists the latest due first.
    expect(await reminders(app, cookie)).toMatchObject([
      { title: "Haircut" },
      { title: "Dentist cleaning" },
      { title: "Dentist cleaning" },
    ]);
  });

  it("refuse offsets that aren't whole minutes from the start up to 4 weeks before, or repeat", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");

    for (const reminderMinutes of [[-5], [1.5], [40_321], [120, 120]]) {
      const res = await send(app, "POST", "/api/v1/appointments", cookie, { ...dentist, reminderMinutes });
      expect(res.status).toBe(400);
      const prefs = await send(app, "PATCH", "/api/v1/preferences", cookie, { appointmentReminderMinutes: reminderMinutes });
      expect(prefs.status).toBe(400);
    }
  });
});

describe("the reminder sweep", () => {
  /** Appointments for `cookie` that send `count` Reminders all due by 2026-10-22 15:30 UTC, ten to an Appointment. */
  async function manyDue(app: App, cookie: string, count: number) {
    const offsets = [0, 15, 30, 45, 60, 75, 90, 105, 120, 135];
    for (let added = 0; added < count; added += offsets.length) {
      await addAppointment(app, cookie, {
        ...dentist,
        title: `Appointment ${added / offsets.length + 1}`,
        reminderMinutes: offsets.slice(0, count - added),
      });
    }
  }

  it("catches up on sends missed while sweeps didn't run, however long ago they were due", async () => {
    const { app, signUp, sweep } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    await addAppointment(app, cookie, dentist);
    await addAppointment(app, cookie, { ...dentist, title: "Haircut", date: "2026-10-25" });

    // No sweep ran for days (the session stays good for a week); the next sends all four, both of each Appointment's.
    at("2026-10-26T00:00:00Z");
    expect(await sweep()).toMatchObject({ sent: 4 });
    expect(await sweep()).toMatchObject({ sent: 0 });
    expect(await unreadCount(app, cookie)).toEqual({ count: 4 });
  });

  it("sends more than one batch's worth in one sweep", async () => {
    const { app, signUp, sweep } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    await manyDue(app, cookie, 230);

    at("2026-10-22T15:30:00Z");
    expect(await sweep()).toMatchObject({ sent: 230 });
    expect(await unreadCount(app, cookie)).toEqual({ count: 230 });
  });

  // PGlite is one connection, so these sweeps take turns rather than contend for row locks: this checks each send is
  // claimed once across sweeps, not SKIP LOCKED itself, which needs Postgres with several connections.
  it("never sends one twice when sweeps run at once", async () => {
    const { app, signUp, sweep } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    await manyDue(app, cookie, 230);

    at("2026-10-22T15:30:00Z");
    const sweeps = await Promise.all([sweep(), sweep(), sweep()]);

    expect(sweeps.reduce((total, sweep) => total + sweep.sent, 0)).toBe(230);
    expect(await reminders(app, cookie)).toHaveLength(230);
  });

  it("sends each user's Reminders to them alone", async () => {
    const { app, signUp, sweep } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const blake = await signUp("Blake", "blake@example.com");
    await addAppointment(app, avery, dentist);
    await addAppointment(app, blake, { ...dentist, title: "Haircut", reminderMinutes: [120] });

    at("2026-10-22T13:31:00Z");
    await sweep();

    expect(await reminders(app, avery)).toMatchObject([{ title: "Dentist cleaning" }, { title: "Dentist cleaning" }]);
    expect(await reminders(app, blake)).toMatchObject([{ title: "Haircut" }]);
  });
});

describe("Reminder emails", () => {
  it("are sent with each Reminder, to the user, linking back to the Appointment", async () => {
    const { app, signUp, sweep, mail } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const { id } = await addAppointment(app, cookie, dentist);

    at("2026-10-21T15:40:00Z");
    expect(await sweep()).toEqual({ sent: 1, emailed: 1 });

    expect(mail.sent).toEqual([
      {
        to: "avery@example.com",
        subject: "Reminder: Dentist cleaning",
        text: expect.stringContaining("Thu, Oct 22, 2026, 9:30 AM at Elm Street Dental"),
        idempotencyKey: expect.stringMatching(new RegExp(`^reminder-email/[^/]+/appointment:${id}:${Date.parse("2026-10-22T15:30:00Z")}:1440$`)),
      },
    ]);
    expect(mail.sent[0]!.text).toContain(`${origin}/appointments#appointment-${id}`);
  });

  it("aren't sent once the user turns Appointment Reminder emails off, though the Reminders still are", async () => {
    const { app, signUp, sweep, mail } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const blake = await signUp("Blake", "blake@example.com");
    await addAppointment(app, avery, dentist);
    await addAppointment(app, blake, { ...dentist, title: "Haircut", reminderMinutes: [120] });
    const prefs = await send(app, "PATCH", "/api/v1/preferences", avery, { appointmentReminderEmails: false });
    expect(await prefs.json()).toMatchObject({ appointmentReminderEmails: false });

    at("2026-10-22T13:31:00Z");
    expect(await sweep()).toEqual({ sent: 3, emailed: 1 });
    expect(mail.sent).toMatchObject([{ to: "blake@example.com", subject: "Reminder: Haircut" }]);
    expect(await unreadCount(app, avery)).toEqual({ count: 2 });

    // Turned on again, the Reminders already sent stay unemailed.
    await send(app, "PATCH", "/api/v1/preferences", avery, { appointmentReminderEmails: true });
    expect(await sweep()).toEqual({ sent: 0, emailed: 0 });
  });

  it("are skipped for a Reminder more than 24 hours late, which is still sent in the app", async () => {
    const { app, signUp, sweep, mail } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    await addAppointment(app, cookie, dentist);

    // After an outage: 1 day before was due 2026-10-21 15:30 UTC, over 24 hours ago; 2 hours before, under.
    at("2026-10-22T15:31:00Z");
    expect(await sweep()).toEqual({ sent: 2, emailed: 1 });

    expect(mail.sent).toMatchObject([{ idempotencyKey: expect.stringMatching(/:120$/) }]);
    expect(await unreadCount(app, cookie)).toEqual({ count: 2 });
  });

  it("that fail are retried by later sweeps until sent, once each", async () => {
    const { app, signUp, sweep, mail } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    await addAppointment(app, cookie, dentist);
    mail.failing = true;

    at("2026-10-21T15:40:00Z");
    expect(await sweep()).toEqual({ sent: 1, emailed: 0 });
    at("2026-10-21T15:55:00Z");
    expect(await sweep()).toEqual({ sent: 0, emailed: 0 });
    expect(mail.attempts).toBe(2);

    // Resend is back: the first is sent on retry, and the second when it's due, each once however many sweeps run.
    mail.failing = false;
    at("2026-10-22T13:31:00Z");
    const sweeps = await Promise.all([sweep(), sweep()]);
    expect(sweeps.reduce((total, each) => total + each.emailed, 0)).toBeGreaterThanOrEqual(2);
    expect(await sweep()).toEqual({ sent: 0, emailed: 0 });
    expect(mail.sent.map((each) => each.idempotencyKey)).toEqual([
      expect.stringMatching(/:1440$/),
      expect.stringMatching(/:120$/),
    ]);
    expect(await reminders(app, cookie)).toHaveLength(2);
  });

  it("waiting on a retry are dropped once their Appointment is cancelled, marked done or moved", async () => {
    const { app, signUp, sweep, mail } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const cancelled = await addAppointment(app, cookie, { ...dentist, title: "Cancelled", reminderMinutes: [120] });
    const done = await addAppointment(app, cookie, { ...dentist, title: "Done", reminderMinutes: [120] });
    const moved = await addAppointment(app, cookie, { ...dentist, title: "Moved", reminderMinutes: [120] });
    await addAppointment(app, cookie, { ...dentist, title: "Kept", reminderMinutes: [120] });
    mail.failing = true;
    at("2026-10-22T13:31:00Z");
    expect(await sweep()).toEqual({ sent: 4, emailed: 0 });
    mail.failing = false;

    await send(app, "PATCH", `/api/v1/appointments/${cancelled.id}`, cookie, { cancelled: true });
    await send(app, "PATCH", `/api/v1/appointments/${done.id}`, cookie, { done: true });
    await send(app, "PATCH", `/api/v1/appointments/${moved.id}`, cookie, { date: "2026-10-29" });
    at("2026-10-22T13:46:00Z");

    expect(await sweep()).toEqual({ sent: 0, emailed: 1 });
    expect(mail.sent).toMatchObject([{ subject: "Reminder: Kept" }]);
  });

  it("only printed, without a Resend key, are sent once one is set, if no more than 24 hours late", async () => {
    const { app, signUp, sweep, mail } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    await addAppointment(app, cookie, dentist);
    mail.printing = true;

    at("2026-10-21T15:40:00Z");
    expect(await sweep()).toEqual({ sent: 1, emailed: 0 });
    at("2026-10-22T13:31:00Z");
    expect(await sweep()).toEqual({ sent: 1, emailed: 0 });
    expect(mail.attempts).toBe(3);

    // The key is set: the first is now over 24 hours late, so only the second is sent.
    mail.printing = false;
    at("2026-10-22T15:41:00Z");
    expect(await sweep()).toEqual({ sent: 0, emailed: 1 });
    expect(mail.sent).toMatchObject([{ idempotencyKey: expect.stringMatching(/:120$/) }]);
  });

  it("aren't retried once over 24 hours late", async () => {
    const { app, signUp, sweep, mail } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    await addAppointment(app, cookie, { ...dentist, reminderMinutes: [120] });
    mail.failing = true;
    at("2026-10-22T13:31:00Z");
    await sweep();
    mail.failing = false;

    at("2026-10-23T13:31:00Z");
    expect(await sweep()).toEqual({ sent: 0, emailed: 0 });
    expect(mail.sent).toEqual([]);
    expect(mail.attempts).toBe(1);
  });
});

describe("/api/v1/reminders", () => {
  /** Avery, with both of a dentist cleaning's Reminders sent; the latest first. */
  async function withReminders() {
    const { app, signUp, sweep } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    await addAppointment(app, cookie, dentist);
    at("2026-10-22T13:31:00Z");
    await sweep();
    const [latest, earliest] = (await reminders(app, cookie)) as { id: string }[];
    return { app, signUp, cookie, latest: latest!, earliest: earliest! };
  }

  it("marks a Reminder read, and unread again", async () => {
    const { app, cookie, latest } = await withReminders();

    const read = await send(app, "PATCH", `/api/v1/reminders/${latest.id}`, cookie, { read: true });
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ id: latest.id, read: true });
    expect(await unreadCount(app, cookie)).toEqual({ count: 1 });
    expect(await reminders(app, cookie)).toMatchObject([{ read: true }, { read: false }]);

    const unread = await send(app, "PATCH", `/api/v1/reminders/${latest.id}`, cookie, { read: false });
    expect(await unread.json()).toMatchObject({ read: false });
    expect(await unreadCount(app, cookie)).toEqual({ count: 2 });
  });

  it("marks them all read at once", async () => {
    const { app, cookie } = await withReminders();

    expect((await send(app, "POST", "/api/v1/reminders/read-all", cookie)).status).toBe(204);

    expect(await unreadCount(app, cookie)).toEqual({ count: 0 });
    expect(await reminders(app, cookie)).toMatchObject([{ read: true }, { read: true }]);
  });

  it("keeps a Reminder's text after its Appointment changes or is deleted", async () => {
    const { app, cookie } = await withReminders();
    const [appointment] = (await (await send(app, "GET", "/api/v1/appointments", cookie)).json()) as { id: string }[];

    await send(app, "PATCH", `/api/v1/appointments/${appointment!.id}`, cookie, { title: "Renamed" });
    await send(app, "DELETE", `/api/v1/appointments/${appointment!.id}`, cookie);

    expect(await reminders(app, cookie)).toMatchObject([{ title: "Dentist cleaning" }, { title: "Dentist cleaning" }]);
  });

  it("answers 404 for another user's Reminder, or one that doesn't exist, and 400 for a body it can't take", async () => {
    const { app, signUp, cookie, latest } = await withReminders();
    const blake = await signUp("Blake", "blake@example.com");

    expect((await send(app, "PATCH", `/api/v1/reminders/${latest.id}`, blake, { read: true })).status).toBe(404);
    expect((await send(app, "PATCH", "/api/v1/reminders/not-an-id", cookie, { read: true })).status).toBe(404);
    expect((await send(app, "PATCH", `/api/v1/reminders/${latest.id}`, cookie, { read: "yes" })).status).toBe(400);
    await send(app, "POST", "/api/v1/reminders/read-all", blake);
    expect(await unreadCount(app, cookie)).toEqual({ count: 2 });
    expect(await reminders(app, blake)).toEqual([]);
  });

  it("is only for a signed-in user", async () => {
    const { app } = await setup();

    expect((await app.request("/api/v1/reminders")).status).toBe(401);
  });
});

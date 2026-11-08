import { createTestDb } from "@adulting/database/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Email, SendEmailOptions } from "./email";
import type { ReminderMailer } from "./reminder-email";
import { sweepReminders } from "./reminders";
import { cookiesFrom, linkIn, origin, post, testSecret } from "./test-helpers";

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
  const app = createApp({ getDb: () => db, getAuth: () => auth });
  // Reminder emails as Resend would take them: one per idempotency key.
  const sent: (Email & SendEmailOptions)[] = [];
  const mailer: ReminderMailer = {
    appUrl: origin,
    sendEmail: async (email, options) => {
      if (!sent.some((each) => each.idempotencyKey === options.idempotencyKey)) sent.push({ ...email, ...options });
      return "sent";
    },
  };
  const sweep = () => sweepReminders(db, mailer);

  const password = "correct horse battery";

  /** Signs in afresh, as a test that runs months on outlasts a session. */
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

  return { app, signUp, signIn, reminders, sweep, sent };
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

async function addDueDate(app: App, cookie: string, body: Record<string, unknown>) {
  return (await send(app, "POST", "/api/v1/due-dates", cookie, body))!;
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

const avery = "avery@example.com";

/** Rent on the 1st of each month, from 2026-11-01. */
const rent = { title: "Rent", date: "2026-11-01", repeat: "monthly", amountCents: 185_000 };

/** Rent on Autopay, which sends Reminders before and on each date, none Overdue (see "Autopay Reminders"). */
const autopayRent = { ...rent, autopay: true };

describe("Due Date Reminders", () => {
  it("are sent once per occurrence, 3 days before at 08:00 in the user's time zone, each month", async () => {
    const { app, signUp, signIn, reminders, sweep } = await setup();
    const dueDate = await addDueDate(app, await signUp("Avery", avery), rent);

    at("2026-10-29T13:59:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });
    at("2026-10-29T14:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(await sweep()).toMatchObject({ sent: 0 });
    expect(await reminders(avery)).toEqual([
      {
        id: expect.any(String),
        title: "Rent is due",
        body: "Due Nov 1, 2026 · $1,850.00",
        sentAt: "2026-10-29T14:05:00.000Z",
        read: false,
        dueStatus: "due_soon",
      },
    ]);

    // Paid on time, so Nov 1 isn't Overdue; sending one schedules the next.
    await send(app, "PUT", `/api/v1/due-dates/${dueDate.id}/paid/2026-11-01`, await signIn(avery));
    at("2026-11-28T14:59:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });
    at("2026-11-28T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(await reminders(avery)).toMatchObject([
      { title: "Rent is due", body: "Due Dec 1, 2026 · $1,850.00" },
      { title: "Rent is due", body: "Due Nov 1, 2026 · $1,850.00" },
    ]);
  });

  it("are sent the Due Date's own days before, and move when it's changed, without sending twice", async () => {
    const { app, signUp, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const dueDate = await addDueDate(app, cookie, { ...rent, reminderDays: 7 });

    at("2026-10-25T14:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    // Saved again after its Reminder was sent: the same occurrence isn't reminded of again.
    await send(app, "PATCH", `/api/v1/due-dates/${dueDate.id}`, cookie, { reminderDays: 1, amountCents: 190_000 });
    await send(app, "PUT", `/api/v1/due-dates/${dueDate.id}/paid/2026-11-01`, cookie);
    at("2026-10-31T14:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });

    // The next is a day before, at the new days.
    at("2026-11-30T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(await reminders(avery)).toMatchObject([{ body: "Due Dec 1, 2026 · $1,900.00" }, { body: "Due Nov 1, 2026 · $1,850.00" }]);
  });

  it("show the status of the date they're about: Due Soon, then Overdue once it passes unpaid, and none once paid", async () => {
    const { app, signUp, signIn, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const dueDate = await addDueDate(app, cookie, rent);
    at("2026-10-29T14:05:00Z");
    await sweep();
    expect(await reminders(avery)).toMatchObject([{ title: "Rent is due", dueStatus: "due_soon" }]);

    // Nov 1 has passed unpaid.
    at("2026-11-02T15:05:00Z");
    const fresh = await signIn(avery);
    const statuses = async () => (await app.request("/api/v1/reminders", { headers: { cookie: fresh } })).json();
    expect(await statuses()).toMatchObject([{ body: "Due Nov 1, 2026 · $1,850.00", dueStatus: "overdue" }]);

    // Dec 1 falling Due Soon within a wider lead time doesn't change Nov 1's.
    await send(app, "PATCH", `/api/v1/due-dates/${dueDate.id}`, fresh, { reminderDays: 30 });
    expect(await statuses()).toMatchObject([{ body: "Due Nov 1, 2026 · $1,850.00", dueStatus: "overdue" }]);

    await send(app, "PUT", `/api/v1/due-dates/${dueDate.id}/paid/2026-11-01`, fresh);
    expect(await statuses()).toMatchObject([{ dueStatus: null }]);
    await send(app, "DELETE", `/api/v1/due-dates/${dueDate.id}/paid/2026-11-01`, fresh);
    expect(await statuses()).toMatchObject([{ dueStatus: "overdue" }]);

    await send(app, "DELETE", `/api/v1/due-dates/${dueDate.id}`, fresh);
    expect(await statuses()).toMatchObject([{ title: "Rent is due", dueStatus: null }]);
  });

  it("show a later date's Due Soon on its own Reminder while an earlier one is Overdue on its", async () => {
    const { app, signUp, reminders, sweep } = await setup();
    await addDueDate(app, await signUp("Avery", avery), rent);
    at("2026-10-29T14:05:00Z");
    await sweep();
    at("2026-11-02T15:05:00Z");
    await sweep();
    at("2026-11-28T15:05:00Z");
    await sweep();

    expect(await reminders(avery)).toMatchObject([
      { title: "Rent is due", body: "Due Dec 1, 2026 · $1,850.00", dueStatus: "due_soon" },
      { title: "Rent is overdue", body: "Due Nov 1, 2026 · $1,850.00", dueStatus: "overdue" },
      { title: "Rent is due", body: "Due Nov 1, 2026 · $1,850.00", dueStatus: "overdue" },
    ]);
  });

  it("aren't Overdue once their Due Date is on Autopay", async () => {
    const { app, signUp, signIn, sweep } = await setup();
    const dueDate = await addDueDate(app, await signUp("Avery", avery), rent);
    at("2026-10-29T14:05:00Z");
    await sweep();
    at("2026-11-02T15:05:00Z");
    const cookie = await signIn(avery);
    await send(app, "PATCH", `/api/v1/due-dates/${dueDate.id}`, cookie, { autopay: true });

    const statuses = await (await app.request("/api/v1/reminders", { headers: { cookie } })).json();
    expect(statuses).toMatchObject([{ title: "Rent is due", dueStatus: null }]);
  });

  it("don't show Due Soon once their Due Date's date is marked paid, and do again once that's undone", async () => {
    const { app, signUp, signIn, sweep } = await setup();
    const dueDate = await addDueDate(app, await signUp("Avery", avery), rent);
    at("2026-10-29T14:05:00Z");
    await sweep();
    const cookie = await signIn(avery);
    const statuses = async () => (await app.request("/api/v1/reminders", { headers: { cookie } })).json();

    await send(app, "PUT", `/api/v1/due-dates/${dueDate.id}/paid/2026-11-01`, cookie);
    expect(await statuses()).toMatchObject([{ title: "Rent is due", dueStatus: null }]);

    await send(app, "DELETE", `/api/v1/due-dates/${dueDate.id}/paid/2026-11-01`, cookie);
    expect(await statuses()).toMatchObject([{ title: "Rent is due", dueStatus: "due_soon" }]);
  });

  it("are sent at the next sweep for an occurrence within its days, and not for one already past", async () => {
    const { app, signUp, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    await addDueDate(app, cookie, { title: "Water", date: "2026-10-21" });
    await addDueDate(app, cookie, { title: "Old bill", date: "2026-10-19" });

    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(await reminders(avery)).toMatchObject([{ title: "Water is due", body: "Due Oct 21, 2026" }]);
  });

  it("are taken back when the Due Date is moved or deleted before they're sent", async () => {
    const { app, signUp, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const moved = await addDueDate(app, cookie, { title: "Insurance", date: "2026-11-10" });
    const deleted = await addDueDate(app, cookie, { title: "Gym", date: "2026-11-10" });

    await send(app, "PATCH", `/api/v1/due-dates/${moved.id}`, cookie, { date: "2026-11-20" });
    await send(app, "DELETE", `/api/v1/due-dates/${deleted.id}`, cookie);
    at("2026-11-07T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });
    at("2026-11-17T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });

    expect(await reminders(avery)).toMatchObject([{ title: "Insurance is due", body: "Due Nov 20, 2026" }]);
  });

  it("are caught up after missed sweeps, even when the Due Date is saved meanwhile", async () => {
    const { app, signUp, signIn, reminders, sweep } = await setup();
    await signUp("Avery", avery);
    const dueDate = await addDueDate(app, await signIn(avery), { title: "Water", date: "2026-10-25", autopay: true });

    // No sweep ran from its send time until after it fell due; it's renamed in between.
    at("2026-10-26T15:00:00Z");
    await send(app, "PATCH", `/api/v1/due-dates/${dueDate.id}`, await signIn(avery), { title: "Water bill" });
    expect(await sweep()).toMatchObject({ sent: 2 });

    expect(titles(await reminders(avery))).toEqual(["Water bill is due", "Water bill was paid automatically today"]);
  });

  it("follow the user's send time, changed after the Due Date was added", async () => {
    const { app, signUp, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    await addDueDate(app, cookie, rent);

    await send(app, "PATCH", "/api/v1/preferences", cookie, { reminderSendTime: "06:30" });

    at("2026-10-29T12:29:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });
    at("2026-10-29T12:35:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
  });

  it("are emailed with a link to the Due Date, unless the user turned them off", async () => {
    const { app, signUp, signIn, sweep, sent } = await setup();
    const cookie = await signUp("Avery", avery);
    const dueDate = await addDueDate(app, cookie, rent);

    at("2026-10-29T14:05:00Z");
    expect(await sweep()).toEqual({ sent: 1, emailed: 1 });
    expect(sent).toMatchObject([
      {
        to: avery,
        subject: "Reminder: Rent is due",
        text: expect.stringContaining(`${origin}/finance/due-dates#due-date-${dueDate.id}`),
      },
    ]);
    expect(sent[0]?.text).toContain("Due date reminder emails can be turned off in Settings");

    await send(app, "PATCH", "/api/v1/preferences", await signIn(avery), { dueDateReminderEmails: false });
    await send(app, "PUT", `/api/v1/due-dates/${dueDate.id}/paid/2026-11-01`, await signIn(avery));
    at("2026-11-28T15:05:00Z");
    expect(await sweep()).toEqual({ sent: 1, emailed: 0 });
  });

  it("never create or change Transactions", async () => {
    const { app, signUp, signIn, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const collection = await send(app, "POST", "/api/v1/collections", cookie, { name: "Personal" });
    const checking = await send(app, "POST", "/api/v1/accounts", cookie, {
      name: "Checking",
      type: "checking",
      collectionId: collection!.id,
    });
    await addDueDate(app, cookie, { ...rent, accountId: checking!.id });

    at("2026-10-29T14:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });

    const transactions = await app.request("/api/v1/transactions", { headers: { cookie: await signIn(avery) } });
    expect(await transactions.json()).toEqual([]);
  });
});

/** A water bill due once, on 2026-10-25: its Reminder goes on 10-22, its Overdue Reminder on 10-26 at 14:00 UTC. */
const water = { title: "Water", date: "2026-10-25", amountCents: 6_400 };

/** The titles of some Reminders, in alphabetical order (those sent in one sweep can come in either order). */
function titles(reminders: unknown) {
  return (reminders as { title: string }[]).map((reminder) => reminder.title).sort();
}

describe("Overdue Reminders", () => {
  it("are sent once, the day after an unpaid date at the send time, however often the Due Date is saved", async () => {
    const { app, signUp, signIn, reminders, sweep } = await setup();
    const dueDate = await addDueDate(app, await signUp("Avery", avery), water);
    at("2026-10-22T14:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });

    at("2026-10-26T13:59:00Z");
    await send(app, "PATCH", `/api/v1/due-dates/${dueDate.id}`, await signIn(avery), { reminderDays: 5 });
    expect(await sweep()).toMatchObject({ sent: 0 });
    at("2026-10-26T14:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    await send(app, "PATCH", `/api/v1/due-dates/${dueDate.id}`, await signIn(avery), { title: "Water bill" });
    at("2026-11-30T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });

    expect(await reminders(avery)).toEqual([
      {
        id: expect.any(String),
        title: "Water is overdue",
        body: "Due Oct 25, 2026 · $64.00",
        sentAt: "2026-10-26T14:05:00.000Z",
        read: false,
        dueStatus: "overdue",
      },
      expect.objectContaining({ title: "Water is due", dueStatus: "overdue" }),
    ]);
  });

  it("are sent for each unpaid date of a repeating Due Date, catching up missed sweeps", async () => {
    const { app, signUp, reminders, sweep } = await setup();
    await addDueDate(app, await signUp("Avery", avery), { ...rent, autopay: false });
    // No sweep ran through November; the one sending Nov 1's schedules Dec 1's, for the next sweep.
    at("2026-12-02T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 2 });
    expect(await sweep()).toMatchObject({ sent: 1 });

    const sent = (await reminders(avery)) as { title: string; body: string }[];
    expect(sent.map((each) => `${each.title}: ${each.body}`)).toEqual([
      "Rent is overdue: Due Dec 1, 2026 · $1,850.00",
      "Rent is overdue: Due Nov 1, 2026 · $1,850.00",
      "Rent is due: Due Nov 1, 2026 · $1,850.00",
    ]);
  });

  it("are withdrawn once the date is marked paid, and sent once that's undone", async () => {
    const { app, signUp, signIn, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const dueDate = await addDueDate(app, cookie, water);
    await send(app, "PUT", `/api/v1/due-dates/${dueDate.id}/paid/2026-10-25`, cookie);
    at("2026-10-26T14:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(await reminders(avery)).toMatchObject([{ title: "Water is due" }]);

    await send(app, "DELETE", `/api/v1/due-dates/${dueDate.id}/paid/2026-10-25`, await signIn(avery));
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(await reminders(avery)).toMatchObject([{ title: "Water is overdue" }, { title: "Water is due" }]);
  });

  it("are withdrawn when marked paid after being scheduled but before being sent, even by a late sweep", async () => {
    const { app, signUp, signIn, reminders, sweep } = await setup();
    const dueDate = await addDueDate(app, await signUp("Avery", avery), water);
    // No sweep ran at its send time; the date is marked paid before the next.
    at("2026-10-27T15:00:00Z");
    await send(app, "PUT", `/api/v1/due-dates/${dueDate.id}/paid/2026-10-25`, await signIn(avery));
    await sweep();

    expect(await reminders(avery)).toMatchObject([{ title: "Water is due" }]);
  });

  it("are withdrawn once Autopay is turned on, and never sent for Autopay Due Dates", async () => {
    const { app, signUp, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const dueDate = await addDueDate(app, cookie, water);
    await addDueDate(app, cookie, { ...water, title: "Phone", autopay: true });
    await send(app, "PATCH", `/api/v1/due-dates/${dueDate.id}`, cookie, { autopay: true });
    at("2026-10-26T14:05:00Z");
    await sweep();

    // Their Autopay Reminders on the date are caught up instead.
    expect(titles(await reminders(avery))).toEqual([
      "Phone is due",
      "Phone was paid automatically today",
      "Water is due",
      "Water was paid automatically today",
    ]);
  });

  it("aren't sent for dates before the Due Date is tracked from", async () => {
    const { app, signUp, reminders, sweep } = await setup();
    await addDueDate(app, await signUp("Avery", avery), { title: "Old bill", date: "2026-10-19" });
    await sweep();
    at("2026-10-21T14:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });

    expect(await reminders(avery)).toEqual([]);
  });

  it("are withdrawn when the Due Date is moved off the date or deleted", async () => {
    const { app, signUp, signIn, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const moved = await addDueDate(app, cookie, water);
    const deleted = await addDueDate(app, cookie, { ...water, title: "Gym" });
    at("2026-10-22T14:05:00Z");
    await sweep();
    const fresh = await signIn(avery);
    await send(app, "PATCH", `/api/v1/due-dates/${moved.id}`, fresh, { date: "2026-12-25" });
    await send(app, "DELETE", `/api/v1/due-dates/${deleted.id}`, fresh);
    at("2026-10-26T14:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });

    expect(titles(await reminders(avery))).toEqual(["Gym is due", "Water is due"]);
  });

  it("are emailed only while Due Date Reminder emails are on", async () => {
    const { app, signUp, signIn, sweep, sent } = await setup();
    const cookie = await signUp("Avery", avery);
    const dueDate = await addDueDate(app, cookie, { ...rent, date: "2026-10-25" });
    at("2026-10-22T14:05:00Z");
    expect(await sweep()).toEqual({ sent: 1, emailed: 1 });
    at("2026-10-26T14:05:00Z");
    expect(await sweep()).toEqual({ sent: 1, emailed: 1 });
    expect(sent.at(-1)).toMatchObject({
      to: avery,
      subject: "Reminder: Rent is overdue",
      text: expect.stringContaining(`${origin}/finance/due-dates#due-date-${dueDate.id}`),
    });

    await send(app, "PATCH", "/api/v1/preferences", await signIn(avery), { dueDateReminderEmails: false });
    at("2026-11-22T15:05:00Z");
    expect(await sweep()).toEqual({ sent: 1, emailed: 0 });
    at("2026-11-26T15:05:00Z");
    expect(await sweep()).toEqual({ sent: 1, emailed: 0 });
  });
});

/** The title and body of each of some Reminders, as one line each. */
function lines(reminders: unknown) {
  return (reminders as { title: string; body: string }[]).map((reminder) => `${reminder.title}: ${reminder.body}`);
}

describe("Autopay Reminders", () => {
  it("are sent once on each date at the send time, asking for it to be marked paid, and schedule the next", async () => {
    const { app, signUp, reminders, sweep, sent } = await setup();
    const dueDate = await addDueDate(app, await signUp("Avery", avery), autopayRent);
    at("2026-10-29T14:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });

    at("2026-11-01T14:59:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });
    at("2026-11-01T15:05:00Z");
    expect(await sweep()).toEqual({ sent: 1, emailed: 1 });
    expect(await sweep()).toMatchObject({ sent: 0 });
    expect(((await reminders(avery)) as unknown[])[0]).toEqual({
      id: expect.any(String),
      title: "Rent was paid automatically today",
      body: "Mark it paid so its Transaction can be recorded · Due Nov 1, 2026 · $1,850.00",
      sentAt: "2026-11-01T15:05:00.000Z",
      read: false,
      dueStatus: "due_soon",
    });
    expect(sent.at(-1)).toMatchObject({
      to: avery,
      subject: "Reminder: Rent was paid automatically today",
      text: expect.stringContaining(`${origin}/finance/due-dates#due-date-${dueDate.id}`),
    });

    // Never Overdue, nor reminded of again; the next date's come.
    at("2026-11-02T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });
    at("2026-11-28T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    at("2026-12-01T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(lines(await reminders(avery))).toEqual([
      "Rent was paid automatically today: Mark it paid so its Transaction can be recorded · Due Dec 1, 2026 · $1,850.00",
      "Rent is due: Due Dec 1, 2026 · $1,850.00",
      "Rent was paid automatically today: Mark it paid so its Transaction can be recorded · Due Nov 1, 2026 · $1,850.00",
      "Rent is due: Due Nov 1, 2026 · $1,850.00",
    ]);
  });

  it("are emailed only while Due Date Reminder emails are on", async () => {
    const { app, signUp, signIn, sweep } = await setup();
    await addDueDate(app, await signUp("Avery", avery), { ...autopayRent, reminderDays: 0 });
    await send(app, "PATCH", "/api/v1/preferences", await signIn(avery), { dueDateReminderEmails: false });

    at("2026-11-01T15:05:00Z");
    expect(await sweep()).toEqual({ sent: 1, emailed: 0 });
  });

  it("are the only Reminder sent for a date when the Due Date has no lead time", async () => {
    const { app, signUp, reminders, sweep } = await setup();
    await addDueDate(app, await signUp("Avery", avery), { ...autopayRent, reminderDays: 0 });

    at("2026-11-01T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(await sweep()).toMatchObject({ sent: 0 });
    expect(await reminders(avery)).toMatchObject([{ title: "Rent was paid automatically today" }]);
  });

  it("are withdrawn when the date is marked paid first, and sent once that's undone", async () => {
    const { app, signUp, signIn, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const dueDate = await addDueDate(app, cookie, { ...autopayRent, reminderDays: 0 });
    await send(app, "PUT", `/api/v1/due-dates/${dueDate.id}/paid/2026-11-01`, cookie);

    at("2026-11-01T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 0 });
    await send(app, "DELETE", `/api/v1/due-dates/${dueDate.id}/paid/2026-11-01`, await signIn(avery));
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(await reminders(avery)).toMatchObject([{ title: "Rent was paid automatically today" }]);
  });

  it("are withdrawn when marked paid after they fall due but before a late sweep sends them", async () => {
    const { app, signUp, signIn, reminders, sweep } = await setup();
    const dueDate = await addDueDate(app, await signUp("Avery", avery), { ...autopayRent, reminderDays: 0 });

    at("2026-11-01T20:00:00Z");
    await send(app, "PUT", `/api/v1/due-dates/${dueDate.id}/paid/2026-11-01`, await signIn(avery));
    expect(await sweep()).toMatchObject({ sent: 0 });
    expect(await reminders(avery)).toEqual([]);
  });

  it("are withdrawn when the Due Date is moved off the date or Autopay is turned off", async () => {
    const { app, signUp, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const moved = await addDueDate(app, cookie, { ...autopayRent, reminderDays: 0 });
    const turnedOff = await addDueDate(app, cookie, { ...autopayRent, title: "Phone", reminderDays: 0 });
    await send(app, "PATCH", `/api/v1/due-dates/${moved.id}`, cookie, { date: "2026-11-05" });
    await send(app, "PATCH", `/api/v1/due-dates/${turnedOff.id}`, cookie, { autopay: false });

    // Phone gets the Reminders of a Due Date without Autopay instead.
    at("2026-11-01T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(lines(await reminders(avery))).toEqual(["Phone is due: Due Nov 1, 2026 · $1,850.00"]);
    at("2026-11-02T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    at("2026-11-05T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(lines(await reminders(avery))).toEqual([
      "Rent was paid automatically today: Mark it paid so its Transaction can be recorded · Due Nov 5, 2026 · $1,850.00",
      "Phone is overdue: Due Nov 1, 2026 · $1,850.00",
      "Phone is due: Due Nov 1, 2026 · $1,850.00",
    ]);
  });

  it("are withdrawn when Autopay is turned off after they fall due but before a late sweep sends them", async () => {
    const { app, signUp, signIn, reminders, sweep } = await setup();
    const dueDate = await addDueDate(app, await signUp("Avery", avery), { ...autopayRent, reminderDays: 0 });

    at("2026-11-01T20:00:00Z");
    await send(app, "PATCH", `/api/v1/due-dates/${dueDate.id}`, await signIn(avery), { autopay: false });
    await sweep();
    expect(titles(await reminders(avery))).not.toContain("Rent was paid automatically today");
  });

  it("are scheduled once Autopay is turned on", async () => {
    const { app, signUp, reminders, sweep } = await setup();
    const cookie = await signUp("Avery", avery);
    const dueDate = await addDueDate(app, cookie, { ...rent, reminderDays: 0 });
    await send(app, "PATCH", `/api/v1/due-dates/${dueDate.id}`, cookie, { autopay: true });

    at("2026-11-01T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(await reminders(avery)).toMatchObject([{ title: "Rent was paid automatically today" }]);
  });

  it("aren't sent for Due Dates without Autopay", async () => {
    const { app, signUp, reminders, sweep } = await setup();
    await addDueDate(app, await signUp("Avery", avery), { ...rent, reminderDays: 0 });

    at("2026-11-01T15:05:00Z");
    expect(await sweep()).toMatchObject({ sent: 1 });
    expect(await reminders(avery)).toMatchObject([{ title: "Rent is due" }]);
  });
});

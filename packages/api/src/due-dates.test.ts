import { createTestDb } from "@adulting/database/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Email } from "./email";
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

  const password = "correct horse battery";

  /** Signs in afresh, as a session doesn't outlast moving the clock on weeks. */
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

  return { app, signUp, signIn };
}

type App = Awaited<ReturnType<typeof setup>>["app"];

function send(app: App, method: string, path: string, cookie: string, body?: unknown) {
  return app.request(path, {
    method,
    headers: { "content-type": "application/json", origin, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function created(res: Response | Promise<Response>) {
  const awaited = await res;
  expect(awaited.status).toBe(201);
  return (await awaited.json()) as { id: string };
}

async function get(app: App, cookie: string, path: string) {
  return (await send(app, "GET", path, cookie)).json();
}

/** A user with a checking Account, returning their session cookie and the Account. */
async function withAccount(app: App, signUp: (name: string, email: string) => Promise<string>, email: string) {
  const cookie = await signUp("Avery", email);
  const collection = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Personal" }));
  const checking = await created(
    send(app, "POST", "/api/v1/accounts", cookie, { name: "Checking", type: "checking", collectionId: collection.id }),
  );
  return { cookie, collection, checking };
}

// Today is 2026-10-20 in Denver.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T18:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("/api/v1/due-dates", () => {
  it("adds Due Dates, 3 days' notice unless given, and lists them by their next occurrence", async () => {
    const { app, signUp } = await setup();
    const { cookie, checking } = await withAccount(app, signUp, "avery@example.com");

    const rent = await created(
      send(app, "POST", "/api/v1/due-dates", cookie, {
        title: "Rent",
        date: "2026-01-01",
        repeat: "monthly",
        amountCents: 185_000,
        accountId: checking.id,
      }),
    );
    await created(send(app, "POST", "/api/v1/due-dates", cookie, { title: "Estimated tax", date: "2026-10-27", reminderDays: 7 }));
    await created(send(app, "POST", "/api/v1/due-dates", cookie, { title: "Old bill", date: "2026-09-01" }));
    await created(send(app, "POST", "/api/v1/due-dates", cookie, { title: "Balloon payment", date: "2028-06-01" }));
    const rentPrefill = {
      date: "2026-10-20",
      amountCents: 185_000,
      description: "Rent",
      categoryId: null,
      accountId: checking.id,
      liabilityAccountId: null,
    };

    expect(await get(app, cookie, "/api/v1/due-dates")).toEqual([
      {
        id: expect.any(String),
        title: "Estimated tax",
        date: "2026-10-27",
        repeat: null,
        amountCents: null,
        account: null,
        category: null,
        reminderDays: 7,
        autopay: false,
        nextDate: "2026-10-27",
        overdueDates: [],
        // Exactly its 7 days away.
        status: "due_soon",
        dates: [
          {
            date: "2026-10-27",
            paid: false,
            status: "due_soon",
            linkedTransaction: null,
            prefill: {
              date: "2026-10-20",
              amountCents: null,
              description: "Estimated tax",
              categoryId: null,
              accountId: null,
              liabilityAccountId: null,
            },
          },
        ],
      },
      {
        id: rent.id,
        title: "Rent",
        date: "2026-01-01",
        repeat: "monthly",
        amountCents: 185_000,
        account: { id: checking.id, name: "Checking" },
        category: null,
        reminderDays: 3,
        autopay: false,
        nextDate: "2026-11-01",
        overdueDates: [],
        status: null,
        // Its latest date passed, before it was added so not Overdue, still to be marked paid; and its next.
        dates: [
          { date: "2026-10-01", paid: false, status: null, linkedTransaction: null, prefill: rentPrefill },
          { date: "2026-11-01", paid: false, status: null, linkedTransaction: null, prefill: rentPrefill },
        ],
      },
      // More than a year ahead.
      expect.objectContaining({ title: "Balloon payment", nextDate: "2028-06-01", status: null }),
      // Past, and not repeating: nothing still to come. It passed before it was added, so it isn't Overdue.
      expect.objectContaining({
        title: "Old bill",
        nextDate: null,
        overdueDates: [],
        status: null,
        dates: [expect.objectContaining({ date: "2026-09-01", paid: false, status: null })],
      }),
    ]);
  });

  it("edits a Due Date, clearing its repeat, amount and Account with null, and deletes it", async () => {
    const { app, signUp } = await setup();
    const { cookie, checking } = await withAccount(app, signUp, "avery@example.com");
    const rent = await created(
      send(app, "POST", "/api/v1/due-dates", cookie, {
        title: "Rent",
        date: "2026-01-31",
        repeat: "monthly",
        amountCents: 185_000,
        accountId: checking.id,
      }),
    );

    const edited = await send(app, "PATCH", `/api/v1/due-dates/${rent.id}`, cookie, { title: "Lease", reminderDays: 5 });
    expect(await edited.json()).toMatchObject({ title: "Lease", reminderDays: 5, nextDate: "2026-10-31" });
    const cleared = await send(app, "PATCH", `/api/v1/due-dates/${rent.id}`, cookie, {
      repeat: null,
      amountCents: null,
      accountId: null,
    });
    expect(await cleared.json()).toMatchObject({ repeat: null, amountCents: null, account: null, nextDate: null });

    expect((await send(app, "DELETE", `/api/v1/due-dates/${rent.id}`, cookie)).status).toBe(204);
    expect(await get(app, cookie, "/api/v1/due-dates")).toEqual([]);
  });

  it("refuses a Due Date without a title or with a negative amount", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");

    const untitled = await send(app, "POST", "/api/v1/due-dates", cookie, { title: " ", date: "2026-11-01" });
    const negative = await send(app, "POST", "/api/v1/due-dates", cookie, { title: "Rent", date: "2026-11-01", amountCents: -5 });

    expect(untitled.status).toBe(400);
    expect(negative.status).toBe(400);
  });

  it("lists upcoming occurrences over the next 60 days, soonest first, a repeat once for each", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    await created(send(app, "POST", "/api/v1/due-dates", cookie, { title: "Card", date: "2026-08-31", repeat: "monthly" }));
    await created(send(app, "POST", "/api/v1/due-dates", cookie, { title: "Tax", date: "2027-04-15", repeat: "yearly" }));
    await created(send(app, "POST", "/api/v1/due-dates", cookie, { title: "Water", date: "2026-11-30", amountCents: 4_500 }));

    const occurrence = (title: string, date: string, amountCents: number | null) => ({
      dueDateId: expect.any(String),
      title,
      date,
      amountCents,
      account: null,
      category: null,
      paid: false,
      status: null,
      linkedTransaction: null,
      prefill: { date: "2026-10-20", amountCents, description: title, categoryId: null, accountId: null, liabilityAccountId: null },
    });
    expect(await get(app, cookie, "/api/v1/due-dates/upcoming")).toEqual([
      occurrence("Card", "2026-10-31", null),
      occurrence("Card", "2026-11-30", null),
      occurrence("Water", "2026-11-30", 4_500),
    ]);
  });

  it("gives each upcoming date its own Due status, Due Soon within its Due Date's Reminder lead time", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    await created(send(app, "POST", "/api/v1/due-dates", cookie, { title: "Phone", date: "2026-09-22", repeat: "monthly" }));

    expect(await get(app, cookie, "/api/v1/due-dates/upcoming")).toMatchObject([
      { title: "Phone", date: "2026-10-22", status: "due_soon" },
      { title: "Phone", date: "2026-11-22", status: null },
    ]);
    expect(await get(app, cookie, "/api/v1/due-dates")).toMatchObject([{ title: "Phone", status: "due_soon" }]);
  });

  it("marks a date paid, clearing its Due Soon, and undoes it, bringing it back", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const phone = await created(
      send(app, "POST", "/api/v1/due-dates", cookie, { title: "Phone", date: "2026-09-22", repeat: "monthly" }),
    );

    const marked = await send(app, "PUT", `/api/v1/due-dates/${phone.id}/paid/2026-10-22`, cookie);
    expect(marked.status).toBe(200);
    expect(await marked.json()).toMatchObject({
      nextDate: "2026-10-22",
      status: null,
      dates: [
        { date: "2026-09-22", paid: false, status: null },
        { date: "2026-10-22", paid: true, status: null },
        { date: "2026-11-22", paid: false, status: null },
      ],
    });
    expect(await get(app, cookie, "/api/v1/due-dates/upcoming")).toMatchObject([
      { date: "2026-10-22", paid: true, status: null },
      { date: "2026-11-22", paid: false, status: null },
    ]);

    // Marking it again changes nothing.
    expect((await send(app, "PUT", `/api/v1/due-dates/${phone.id}/paid/2026-10-22`, cookie)).status).toBe(200);

    const undone = await send(app, "DELETE", `/api/v1/due-dates/${phone.id}/paid/2026-10-22`, cookie);
    expect(undone.status).toBe(200);
    expect(await undone.json()).toMatchObject({
      status: "due_soon",
      dates: [
        { date: "2026-09-22", paid: false, status: null },
        { date: "2026-10-22", paid: false, status: "due_soon" },
      ],
    });
    expect(await get(app, cookie, "/api/v1/due-dates/upcoming")).toMatchObject([
      { date: "2026-10-22", paid: false, status: "due_soon" },
      { date: "2026-11-22", paid: false, status: null },
    ]);
  });

  it("marks a future or past date paid, and moves the status on to the next date not marked paid", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const card = await created(
      send(app, "POST", "/api/v1/due-dates", cookie, { title: "Card", date: "2026-09-21", repeat: "monthly", reminderDays: 32 }),
    );

    expect((await send(app, "PUT", `/api/v1/due-dates/${card.id}/paid/2026-09-21`, cookie)).status).toBe(200);
    expect((await send(app, "PUT", `/api/v1/due-dates/${card.id}/paid/2026-10-21`, cookie)).status).toBe(200);
    // Nov 21 is 32 days away. Each date shows its own status, so the Due Soon one is Nov 21, not the next.
    expect(await get(app, cookie, "/api/v1/due-dates")).toMatchObject([
      {
        nextDate: "2026-10-21",
        status: "due_soon",
        dates: [
          { date: "2026-09-21", paid: true, status: null },
          { date: "2026-10-21", paid: true, status: null },
          { date: "2026-11-21", paid: false, status: "due_soon" },
        ],
      },
    ]);

    expect((await send(app, "PUT", `/api/v1/due-dates/${card.id}/paid/2026-11-21`, cookie)).status).toBe(200);
    expect(await get(app, cookie, "/api/v1/due-dates")).toMatchObject([{ status: null }]);
  });

  it("records no Transaction itself when a date is marked paid or undone, only offering one", async () => {
    const { app, signUp } = await setup();
    const { cookie, checking } = await withAccount(app, signUp, "avery@example.com");
    const rent = await created(
      send(app, "POST", "/api/v1/due-dates", cookie, {
        title: "Rent",
        date: "2026-10-21",
        amountCents: 185_000,
        accountId: checking.id,
      }),
    );

    await send(app, "PUT", `/api/v1/due-dates/${rent.id}/paid/2026-10-21`, cookie);
    expect(await get(app, cookie, "/api/v1/transactions")).toEqual([]);
    await send(app, "DELETE", `/api/v1/due-dates/${rent.id}/paid/2026-10-21`, cookie);
    expect(await get(app, cookie, "/api/v1/transactions")).toEqual([]);
  });

  it("refuses to mark paid a date the Due Date doesn't fall on", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const rent = await created(send(app, "POST", "/api/v1/due-dates", cookie, { title: "Rent", date: "2026-01-01", repeat: "monthly" }));

    const offDay = await send(app, "PUT", `/api/v1/due-dates/${rent.id}/paid/2026-11-02`, cookie);
    const beforeFirst = await send(app, "PUT", `/api/v1/due-dates/${rent.id}/paid/2025-12-01`, cookie);
    const notADate = await send(app, "PUT", `/api/v1/due-dates/${rent.id}/paid/2026-13-01`, cookie);

    expect(offDay.status).toBe(400);
    expect(await offDay.json()).toEqual({ error: "not_due_on_date", message: "Choose a date this is due on." });
    expect(beforeFirst.status).toBe(400);
    expect(notADate.status).toBe(404);
    expect(await get(app, cookie, "/api/v1/due-dates")).toMatchObject([
      { dates: [{ date: "2026-10-01", paid: false }, { date: "2026-11-01", paid: false }] },
    ]);
  });

  it("forgets a Due Date's paid dates when it's deleted, and doesn't use those its schedule no longer falls on", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const phone = await created(
      send(app, "POST", "/api/v1/due-dates", cookie, { title: "Phone", date: "2026-09-22", repeat: "monthly" }),
    );
    await send(app, "PUT", `/api/v1/due-dates/${phone.id}/paid/2026-10-22`, cookie);

    // Moved to the 21st, then back: the mark on the 22nd is kept for when it falls there again.
    const moved = await send(app, "PATCH", `/api/v1/due-dates/${phone.id}`, cookie, { date: "2026-09-21" });
    expect(await moved.json()).toMatchObject({
      nextDate: "2026-10-21",
      status: "due_soon",
      dates: [{ date: "2026-09-21" }, { date: "2026-10-21", paid: false }],
    });
    expect(await get(app, cookie, "/api/v1/due-dates/upcoming")).toMatchObject([{ date: "2026-10-21", paid: false }, {}]);
    const back = await send(app, "PATCH", `/api/v1/due-dates/${phone.id}`, cookie, { date: "2026-09-22" });
    expect(await back.json()).toMatchObject({
      nextDate: "2026-10-22",
      status: null,
      dates: [{ date: "2026-09-22" }, { date: "2026-10-22", paid: true }, { date: "2026-11-22", paid: false }],
    });

    expect((await send(app, "DELETE", `/api/v1/due-dates/${phone.id}`, cookie)).status).toBe(204);
    expect((await send(app, "DELETE", `/api/v1/due-dates/${phone.id}/paid/2026-10-22`, cookie)).status).toBe(404);
  });

  it("keeps a Due Date when its Account is deleted, dropping only the link", async () => {
    const { app, signUp } = await setup();
    const { cookie, checking } = await withAccount(app, signUp, "avery@example.com");
    await created(send(app, "POST", "/api/v1/due-dates", cookie, { title: "Rent", date: "2026-11-01", accountId: checking.id }));

    expect((await send(app, "DELETE", `/api/v1/accounts/${checking.id}`, cookie)).status).toBe(204);

    expect(await get(app, cookie, "/api/v1/due-dates")).toMatchObject([{ title: "Rent", account: null }]);
  });
});

describe("Overdue Due Dates", () => {
  function at(instant: string) {
    vi.setSystemTime(new Date(instant));
  }

  it("lists each date passed unpaid since it was added, until each is marked paid", async () => {
    const { app, signUp, signIn } = await setup();
    const rent = await created(
      send(app, "POST", "/api/v1/due-dates", await signUp("Avery", "avery@example.com"), {
        title: "Rent",
        date: "2026-10-01",
        repeat: "monthly",
      }),
    );

    // Oct 1 passed before it was added; Nov 1 and Dec 1 since.
    at("2026-12-10T18:00:00Z");
    const cookie = await signIn("avery@example.com");
    expect(await get(app, cookie, "/api/v1/due-dates")).toMatchObject([
      { title: "Rent", nextDate: "2027-01-01", overdueDates: ["2026-11-01", "2026-12-01"], status: "overdue" },
    ]);

    const marked = await send(app, "PUT", `/api/v1/due-dates/${rent.id}/paid/2026-11-01`, cookie);
    expect(await marked.json()).toMatchObject({ overdueDates: ["2026-12-01"], status: "overdue" });
    const cleared = await send(app, "PUT", `/api/v1/due-dates/${rent.id}/paid/2026-12-01`, cookie);
    // Its latest date passed is still shown, paid, so marking it can be undone.
    expect(await cleared.json()).toMatchObject({
      overdueDates: [],
      status: null,
      dates: [
        { date: "2026-12-01", paid: true, status: null },
        { date: "2027-01-01", paid: false, status: null },
      ],
    });

    // Undone, it's Overdue again.
    const undone = await send(app, "DELETE", `/api/v1/due-dates/${rent.id}/paid/2026-12-01`, cookie);
    expect(await undone.json()).toMatchObject({
      overdueDates: ["2026-12-01"],
      status: "overdue",
      dates: [{ date: "2026-12-01", paid: false, status: "overdue" }, { date: "2027-01-01" }],
    });
  });

  it("is never Overdue with Autopay, though still Due Soon", async () => {
    const { app, signUp, signIn } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const card = await created(
      send(app, "POST", "/api/v1/due-dates", cookie, { title: "Card", date: "2026-10-22", repeat: "monthly", autopay: true }),
    );
    expect(await get(app, cookie, `/api/v1/due-dates/upcoming`)).toMatchObject([{ status: "due_soon" }, { status: null }]);
    expect(await get(app, cookie, "/api/v1/due-dates")).toMatchObject([{ id: card.id, autopay: true, status: "due_soon" }]);

    at("2026-11-25T18:00:00Z");
    expect(await get(app, await signIn("avery@example.com"), "/api/v1/due-dates")).toMatchObject([
      // Its date passed isn't Overdue, but can still be marked paid.
      { autopay: true, overdueDates: [], status: null, dates: [{ date: "2026-11-22", paid: false, status: null }, {}] },
    ]);
  });

  it("clears its Overdue dates when Autopay is turned on, and counts only from the day it's turned off again", async () => {
    const { app, signUp, signIn } = await setup();
    const rent = await created(
      send(app, "POST", "/api/v1/due-dates", await signUp("Avery", "avery@example.com"), {
        title: "Rent",
        date: "2026-11-01",
        repeat: "monthly",
      }),
    );
    at("2026-12-10T18:00:00Z");
    const cookie = await signIn("avery@example.com");
    const path = `/api/v1/due-dates/${rent.id}`;

    // Saying it's still off changes nothing.
    const stillOff = await send(app, "PATCH", path, cookie, { autopay: false, title: "Lease" });
    expect(await stillOff.json()).toMatchObject({ overdueDates: ["2026-11-01", "2026-12-01"], status: "overdue" });

    const on = await send(app, "PATCH", path, cookie, { autopay: true });
    expect(await on.json()).toMatchObject({ autopay: true, overdueDates: [], status: null });
    const off = await send(app, "PATCH", path, cookie, { autopay: false });
    expect(await off.json()).toMatchObject({ autopay: false, overdueDates: [], status: null });

    at("2027-01-05T18:00:00Z");
    expect(await get(app, await signIn("avery@example.com"), "/api/v1/due-dates")).toMatchObject([
      { overdueDates: ["2027-01-01"], status: "overdue" },
    ]);
  });

  it("lists Overdue Due Dates first, a one-time one once it has passed unpaid", async () => {
    const { app, signUp, signIn } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    await created(send(app, "POST", "/api/v1/due-dates", cookie, { title: "Rent", date: "2026-10-25" }));
    await created(send(app, "POST", "/api/v1/due-dates", cookie, { title: "Water", date: "2026-10-21" }));
    const phone = await created(send(app, "POST", "/api/v1/due-dates", cookie, { title: "Phone", date: "2026-10-21" }));
    await created(send(app, "POST", "/api/v1/due-dates", cookie, { title: "Card", date: "2026-10-21", autopay: true }));

    at("2026-10-23T18:00:00Z");
    const fresh = await signIn("avery@example.com");
    await send(app, "PUT", `/api/v1/due-dates/${phone.id}/paid/2026-10-21`, fresh);
    expect(await get(app, fresh, "/api/v1/due-dates")).toMatchObject([
      { title: "Water", nextDate: null, overdueDates: ["2026-10-21"], status: "overdue" },
      { title: "Rent", nextDate: "2026-10-25", status: "due_soon" },
      // Passed, but paid or on Autopay.
      { title: "Phone", nextDate: null, overdueDates: [], status: null },
      { title: "Card", nextDate: null, overdueDates: [], status: null },
    ]);
  });

  it("gives an upcoming date today Due Soon, not Overdue", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    await created(send(app, "POST", "/api/v1/due-dates", cookie, { title: "Water", date: "2026-10-20" }));

    expect(await get(app, cookie, "/api/v1/due-dates/upcoming")).toMatchObject([{ date: "2026-10-20", status: "due_soon" }]);
  });

  it("refuses an Autopay that isn't yes or no", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");

    const res = await send(app, "POST", "/api/v1/due-dates", cookie, { title: "Rent", date: "2026-11-01", autopay: "yes" });
    expect(res.status).toBe(400);
  });
});

describe("a Due Date's Category", () => {
  /** A user with an expense and an income Category, returning their session cookie and the Categories. */
  async function withCategories(app: App, signUp: (name: string, email: string) => Promise<string>, email: string) {
    const cookie = await signUp("Avery", email);
    const utilities = await created(send(app, "POST", "/api/v1/categories", cookie, { name: "Utilities", type: "expense" }));
    const salary = await created(send(app, "POST", "/api/v1/categories", cookie, { name: "Salary", type: "income" }));
    return { cookie, utilities, salary };
  }

  it("is set and changed on create and edit, and cleared with null", async () => {
    const { app, signUp } = await setup();
    const { cookie, utilities } = await withCategories(app, signUp, "avery@example.com");
    const groceries = await created(send(app, "POST", "/api/v1/categories", cookie, { name: "Groceries", type: "expense" }));

    const water = await created(
      send(app, "POST", "/api/v1/due-dates", cookie, { title: "Water", date: "2026-11-01", categoryId: utilities.id }),
    );
    expect(water).toMatchObject({ category: { id: utilities.id, name: "Utilities", archived: false } });
    const changed = await send(app, "PATCH", `/api/v1/due-dates/${water.id}`, cookie, { categoryId: groceries.id });
    expect(await changed.json()).toMatchObject({ category: { id: groceries.id, name: "Groceries", archived: false } });
    const cleared = await send(app, "PATCH", `/api/v1/due-dates/${water.id}`, cookie, { categoryId: null });
    expect(await cleared.json()).toMatchObject({ title: "Water", category: null });
  });

  it("refuses an income Category, another user's, or a missing one", async () => {
    const { app, signUp } = await setup();
    const avery = await withCategories(app, signUp, "avery@example.com");
    const blake = await signUp("Blake", "blake@example.com");
    const own = await created(send(app, "POST", "/api/v1/due-dates", avery.cookie, { title: "Water", date: "2026-11-01" }));
    const missing = "00000000-0000-4000-8000-000000000000";

    const income = await send(app, "POST", "/api/v1/due-dates", avery.cookie, {
      title: "Paycheck",
      date: "2026-11-01",
      categoryId: avery.salary.id,
    });
    const incomeEdit = await send(app, "PATCH", `/api/v1/due-dates/${own.id}`, avery.cookie, { categoryId: avery.salary.id });
    const others = await send(app, "POST", "/api/v1/due-dates", blake, {
      title: "Water",
      date: "2026-11-01",
      categoryId: avery.utilities.id,
    });
    const missingEdit = await send(app, "PATCH", `/api/v1/due-dates/${own.id}`, avery.cookie, { categoryId: missing });

    expect(income.status).toBe(400);
    expect(await income.json()).toMatchObject({ error: "category_not_expense" });
    expect(incomeEdit.status).toBe(400);
    expect(others.status).toBe(404);
    expect(await others.json()).toEqual({ error: "category_not_found" });
    expect(missingEdit.status).toBe(404);
    expect(await missingEdit.json()).toEqual({ error: "category_not_found" });
    expect(await get(app, blake, "/api/v1/due-dates")).toEqual([]);
    expect(await get(app, avery.cookie, "/api/v1/due-dates")).toMatchObject([{ title: "Water", category: null }]);
  });

  it("keeps an archived Category already set, saving it unchanged, but refuses newly setting one", async () => {
    const { app, signUp } = await setup();
    const { cookie, utilities } = await withCategories(app, signUp, "avery@example.com");
    const water = await created(
      send(app, "POST", "/api/v1/due-dates", cookie, { title: "Water", date: "2026-11-01", categoryId: utilities.id }),
    );
    const gas = await created(send(app, "POST", "/api/v1/due-dates", cookie, { title: "Gas", date: "2026-11-02" }));
    await send(app, "PATCH", `/api/v1/categories/${utilities.id}`, cookie, { archived: true });

    expect(await get(app, cookie, "/api/v1/due-dates")).toMatchObject([
      { title: "Water", category: { id: utilities.id, name: "Utilities", archived: true } },
      { title: "Gas", category: null },
    ]);
    expect(await get(app, cookie, "/api/v1/due-dates/upcoming")).toMatchObject([
      { title: "Water", category: { id: utilities.id, name: "Utilities", archived: true } },
      { title: "Gas", category: null },
    ]);
    // As the edit form sends it: every field, the Category unchanged.
    const saved = await send(app, "PATCH", `/api/v1/due-dates/${water.id}`, cookie, {
      title: "Water bill",
      date: "2026-11-01",
      categoryId: utilities.id,
    });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ title: "Water bill", category: { id: utilities.id, archived: true } });

    const set = await send(app, "PATCH", `/api/v1/due-dates/${gas.id}`, cookie, { categoryId: utilities.id });
    const added = await send(app, "POST", "/api/v1/due-dates", cookie, { title: "Sewer", date: "2026-11-03", categoryId: utilities.id });
    expect(set.status).toBe(409);
    expect(await set.json()).toMatchObject({ error: "category_archived" });
    expect(added.status).toBe(409);
    expect(await added.json()).toMatchObject({ error: "category_archived" });
  });

  it("doesn't keep its Category from being deleted, and deleting it clears it from the Due Date only", async () => {
    const { app, signUp } = await setup();
    const { cookie, utilities } = await withCategories(app, signUp, "avery@example.com");
    await created(
      send(app, "POST", "/api/v1/due-dates", cookie, {
        title: "Water",
        date: "2026-11-01",
        repeat: "monthly",
        amountCents: 6_800,
        categoryId: utilities.id,
      }),
    );
    const [before] = (await get(app, cookie, "/api/v1/due-dates")) as { dates: { prefill: object }[] }[];

    expect(await get(app, cookie, "/api/v1/categories")).toMatchObject([{ name: "Utilities", deletable: true }, { name: "Salary" }]);
    expect((await send(app, "DELETE", `/api/v1/categories/${utilities.id}`, cookie)).status).toBe(204);

    // Its dates no longer offer the Category either.
    const dates = before!.dates.map((date) => ({ ...date, prefill: { ...date.prefill, categoryId: null } }));
    expect(await get(app, cookie, "/api/v1/due-dates")).toEqual([{ ...before, category: null, dates }]);
  });
});

describe("a paid date's Transaction", () => {
  /** A user with checking, a card and a Housing Category, and Rent due monthly on the 15th from checking. */
  async function withRent(app: App, signUp: (name: string, email: string) => Promise<string>, email: string) {
    const { cookie, collection, checking } = await withAccount(app, signUp, email);
    const card = await created(
      send(app, "POST", "/api/v1/accounts", cookie, { name: "Visa", type: "credit_card", collectionId: collection.id }),
    );
    const housing = await created(send(app, "POST", "/api/v1/categories", cookie, { name: "Housing", type: "expense" }));
    const rent = await created(
      send(app, "POST", "/api/v1/due-dates", cookie, {
        title: "Rent",
        date: "2026-09-15",
        repeat: "monthly",
        amountCents: 185_000,
        accountId: checking.id,
        categoryId: housing.id,
      }),
    );
    return { cookie, collection, checking, card, housing, rent };
  }

  it("offers each date a Transaction prefilled from its Due Date, none yet recorded", async () => {
    const { app, signUp } = await setup();
    const { cookie, checking, housing } = await withRent(app, signUp, "avery@example.com");

    expect(await get(app, cookie, "/api/v1/due-dates")).toMatchObject([
      {
        dates: [
          {
            date: "2026-10-15",
            paid: false,
            linkedTransaction: null,
            prefill: {
              date: "2026-10-20",
              amountCents: 185_000,
              description: "Rent",
              categoryId: housing.id,
              accountId: checking.id,
              liabilityAccountId: null,
            },
          },
          { date: "2026-11-15", linkedTransaction: null, prefill: { date: "2026-10-20" } },
        ],
      },
    ]);
  });

  it("records a Transaction for a paid date, linked to it, which the Budget Month's actual counts", async () => {
    const { app, signUp } = await setup();
    const { cookie, rent, housing } = await withRent(app, signUp, "avery@example.com");
    await send(app, "POST", "/api/v1/budget-months", cookie, { month: "2026-10" });
    const marked = (await (await send(app, "PUT", `/api/v1/due-dates/${rent.id}/paid/2026-10-15`, cookie)).json()) as {
      dates: { date: string; prefill: Record<string, unknown> }[];
    };
    const { prefill } = marked.dates.find(({ date }) => date === "2026-10-15")!;

    // The prefill as the user saves it, with the amount actually paid.
    const recorded = await send(app, "POST", `/api/v1/due-dates/${rent.id}/paid/2026-10-15/transaction`, cookie, {
      ...prefill,
      amountCents: 186_250,
    });

    expect(recorded.status).toBe(201);
    const transaction = (await recorded.json()) as { id: string };
    expect(transaction).toMatchObject({ date: "2026-10-20", amountCents: 186_250, description: "Rent", categoryId: housing.id });
    expect(await get(app, cookie, "/api/v1/transactions")).toMatchObject([{ id: transaction.id }]);
    expect(await get(app, cookie, "/api/v1/due-dates")).toMatchObject([
      { dates: [{ date: "2026-10-15", paid: true, linkedTransaction: { id: transaction.id } }, { date: "2026-11-15", linkedTransaction: null }] },
    ]);
    expect(await get(app, cookie, "/api/v1/budget-months/2026-10")).toMatchObject({
      actuals: [{ categoryId: housing.id, actualCents: 186_250 }],
    });
  });

  it("leaves a date marked paid with no Transaction until one is recorded", async () => {
    const { app, signUp } = await setup();
    const { cookie, rent } = await withRent(app, signUp, "avery@example.com");

    await send(app, "PUT", `/api/v1/due-dates/${rent.id}/paid/2026-10-15`, cookie);

    expect(await get(app, cookie, "/api/v1/transactions")).toEqual([]);
    expect(await get(app, cookie, "/api/v1/due-dates")).toMatchObject([
      { dates: [{ date: "2026-10-15", paid: true, linkedTransaction: null }, {}] },
    ]);
  });

  it("refuses a second Transaction for the same date, or one for a date not marked paid", async () => {
    const { app, signUp } = await setup();
    const { cookie, rent, checking, housing } = await withRent(app, signUp, "avery@example.com");
    const input = { date: "2026-10-20", amountCents: 185_000, description: "Rent", categoryId: housing.id, accountId: checking.id };
    const path = `/api/v1/due-dates/${rent.id}/paid/2026-10-15/transaction`;

    const unpaid = await send(app, "POST", path, cookie, input);
    expect(unpaid.status).toBe(409);
    expect(await unpaid.json()).toEqual({
      error: "not_paid",
      message: "Mark this date paid before recording its transaction.",
    });

    await send(app, "PUT", `/api/v1/due-dates/${rent.id}/paid/2026-10-15`, cookie);
    expect((await send(app, "POST", path, cookie, input)).status).toBe(201);
    const second = await send(app, "POST", path, cookie, input);
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({
      error: "transaction_recorded",
      message: "This date's transaction is already recorded.",
    });
    expect(await get(app, cookie, "/api/v1/transactions")).toHaveLength(1);
  });

  it("refuses a Transaction for a date the Due Date doesn't fall on", async () => {
    const { app, signUp } = await setup();
    const { cookie, rent, checking, housing } = await withRent(app, signUp, "avery@example.com");
    const input = { date: "2026-10-20", amountCents: 185_000, description: "Rent", categoryId: housing.id, accountId: checking.id };

    const offDay = await send(app, "POST", `/api/v1/due-dates/${rent.id}/paid/2026-10-16/transaction`, cookie, input);

    expect(offDay.status).toBe(400);
    expect(await offDay.json()).toEqual({ error: "not_due_on_date", message: "Choose a date this is due on." });
    expect(await get(app, cookie, "/api/v1/transactions")).toEqual([]);
  });

  it("validates it like any Transaction, recording nothing when refused", async () => {
    const { app, signUp } = await setup();
    const { cookie, rent, checking, card, housing } = await withRent(app, signUp, "avery@example.com");
    await send(app, "PUT", `/api/v1/due-dates/${rent.id}/paid/2026-10-15`, cookie);
    const path = `/api/v1/due-dates/${rent.id}/paid/2026-10-15/transaction`;
    const input = { date: "2026-10-20", amountCents: 185_000, description: "Rent", categoryId: housing.id, accountId: checking.id };

    const noAmount = await send(app, "POST", path, cookie, { ...input, amountCents: null });
    const fromCard = await send(app, "POST", path, cookie, { ...input, accountId: card.id });
    await send(app, "PATCH", `/api/v1/categories/${housing.id}`, cookie, { archived: true });
    const archived = await send(app, "POST", path, cookie, input);

    expect(noAmount.status).toBe(400);
    expect(fromCard.status).toBe(400);
    expect(await fromCard.json()).toMatchObject({ error: "not_cash_account" });
    expect(archived.status).toBe(409);
    expect(await archived.json()).toMatchObject({ error: "category_archived" });
    expect(await get(app, cookie, "/api/v1/transactions")).toEqual([]);
    expect(await get(app, cookie, "/api/v1/due-dates")).toMatchObject([{ dates: [{ linkedTransaction: null }, {}] }]);
  });

  it("prefills a liability Due Date as paying it, from the cash Account its latest Transaction was paid from", async () => {
    const { app, signUp } = await setup();
    const { cookie, checking, card, housing } = await withRent(app, signUp, "avery@example.com");
    const visa = await created(
      send(app, "POST", "/api/v1/due-dates", cookie, {
        title: "Visa",
        date: "2026-09-25",
        repeat: "monthly",
        accountId: card.id,
        categoryId: housing.id,
        autopay: true,
      }),
    );

    const dates = async () =>
      ((await get(app, cookie, "/api/v1/due-dates")) as { id: string; dates: { prefill: unknown }[] }[]).find(
        ({ id }) => id === visa.id,
      )!.dates;
    // Autopay dates it on the date itself; with no amount, that's blank.
    expect(await dates()).toMatchObject([
      { prefill: { date: "2026-09-25", amountCents: null, accountId: null, liabilityAccountId: card.id } },
      { prefill: { date: "2026-10-25", accountId: null, liabilityAccountId: card.id } },
    ]);

    await send(app, "PUT", `/api/v1/due-dates/${visa.id}/paid/2026-09-25`, cookie);
    await send(app, "POST", `/api/v1/due-dates/${visa.id}/paid/2026-09-25/transaction`, cookie, {
      date: "2026-09-25",
      amountCents: 42_000,
      description: "Visa",
      categoryId: housing.id,
      accountId: checking.id,
      liabilityAccountId: card.id,
    });

    expect(await dates()).toMatchObject([
      { prefill: { accountId: checking.id, liabilityAccountId: card.id } },
      { prefill: { date: "2026-10-25", accountId: checking.id, liabilityAccountId: card.id } },
    ]);
  });

  it("lets a linked Transaction be deleted, leaving its date paid with none, and its Due Date be deleted, keeping it", async () => {
    const { app, signUp } = await setup();
    const { cookie, rent, checking, housing } = await withRent(app, signUp, "avery@example.com");
    const input = { date: "2026-10-20", amountCents: 185_000, description: "Rent", categoryId: housing.id, accountId: checking.id };
    for (const date of ["2026-10-15", "2026-11-15"]) {
      await send(app, "PUT", `/api/v1/due-dates/${rent.id}/paid/${date}`, cookie);
    }
    const first = await created(send(app, "POST", `/api/v1/due-dates/${rent.id}/paid/2026-10-15/transaction`, cookie, input));
    const second = await created(send(app, "POST", `/api/v1/due-dates/${rent.id}/paid/2026-11-15/transaction`, cookie, input));

    expect((await send(app, "DELETE", `/api/v1/transactions/${first.id}`, cookie)).status).toBe(204);
    expect(await get(app, cookie, "/api/v1/due-dates")).toMatchObject([
      { dates: [{ date: "2026-10-15", paid: true, linkedTransaction: null }, { date: "2026-11-15", linkedTransaction: { id: second.id } }, {}] },
    ]);

    expect((await send(app, "DELETE", `/api/v1/due-dates/${rent.id}`, cookie)).status).toBe(204);
    expect(await get(app, cookie, "/api/v1/transactions")).toMatchObject([{ id: second.id }]);
  });

  it("deletes a date's linked Transaction with its paid mark when it's unmarked, dropping the Budget Month's actual", async () => {
    const { app, signUp } = await setup();
    const { cookie, rent, checking, housing } = await withRent(app, signUp, "avery@example.com");
    await send(app, "POST", "/api/v1/budget-months", cookie, { month: "2026-10" });
    await send(app, "PUT", `/api/v1/due-dates/${rent.id}/paid/2026-10-15`, cookie);
    const input = { date: "2026-10-20", amountCents: 186_250, description: "Rent", categoryId: housing.id, accountId: checking.id };
    const transaction = await created(
      send(app, "POST", `/api/v1/due-dates/${rent.id}/paid/2026-10-15/transaction`, cookie, input),
    );
    expect(await get(app, cookie, "/api/v1/due-dates")).toMatchObject([
      { dates: [{ date: "2026-10-15", linkedTransaction: { id: transaction.id, amountCents: 186_250 } }, {}] },
    ]);
    expect(await get(app, cookie, "/api/v1/budget-months/2026-10")).toMatchObject({
      actuals: [{ categoryId: housing.id, actualCents: 186_250 }],
    });

    const undone = await send(app, "DELETE", `/api/v1/due-dates/${rent.id}/paid/2026-10-15`, cookie);

    expect(undone.status).toBe(200);
    expect(await undone.json()).toMatchObject({
      transactionDeleted: true,
      dates: [{ date: "2026-10-15", paid: false, linkedTransaction: null }, {}],
    });
    expect(await get(app, cookie, "/api/v1/transactions")).toEqual([]);
    expect(await get(app, cookie, "/api/v1/budget-months/2026-10")).toMatchObject({ actuals: [] });
  });

  it("unmarks a date with no linked Transaction alone, deleting none", async () => {
    const { app, signUp } = await setup();
    const { cookie, rent, checking, housing } = await withRent(app, signUp, "avery@example.com");
    const input = { date: "2026-10-20", amountCents: 185_000, description: "Rent", categoryId: housing.id, accountId: checking.id };
    // A Transaction recorded on its own, like the one the date offers but not linked to it.
    const unlinked = await created(send(app, "POST", "/api/v1/transactions", cookie, input));
    const marked = await send(app, "PUT", `/api/v1/due-dates/${rent.id}/paid/2026-10-15`, cookie);
    expect(await marked.json()).toMatchObject({ transactionDeleted: false });

    const undone = await send(app, "DELETE", `/api/v1/due-dates/${rent.id}/paid/2026-10-15`, cookie);

    expect(undone.status).toBe(200);
    expect(await undone.json()).toMatchObject({ transactionDeleted: false, dates: [{ date: "2026-10-15", paid: false }, {}] });
    expect(await get(app, cookie, "/api/v1/transactions")).toMatchObject([{ id: unlinked.id }]);
  });

  it("keeps a linked Transaction's Due Date, paid mark and link when the Transaction is edited", async () => {
    const { app, signUp } = await setup();
    const { cookie, collection, rent, checking, housing } = await withRent(app, signUp, "avery@example.com");
    const savings = await created(
      send(app, "POST", "/api/v1/accounts", cookie, { name: "Savings", type: "savings", collectionId: collection.id }),
    );
    const utilities = await created(send(app, "POST", "/api/v1/categories", cookie, { name: "Utilities", type: "expense" }));
    await send(app, "PUT", `/api/v1/due-dates/${rent.id}/paid/2026-10-15`, cookie);
    const input = { date: "2026-10-20", amountCents: 185_000, description: "Rent", categoryId: housing.id, accountId: checking.id };
    const transaction = await created(
      send(app, "POST", `/api/v1/due-dates/${rent.id}/paid/2026-10-15/transaction`, cookie, input),
    );
    type Listed = { dates: { date: string }[] } & Record<string, unknown>;
    const [before] = (await get(app, cookie, "/api/v1/due-dates")) as Listed[];

    const edited = await send(app, "PATCH", `/api/v1/transactions/${transaction.id}`, cookie, {
      amountCents: 190_000,
      categoryId: utilities.id,
      accountId: savings.id,
      date: "2026-10-01",
    });

    expect(edited.status).toBe(200);
    const [after] = (await get(app, cookie, "/api/v1/due-dates")) as Listed[];
    expect(after).toMatchObject({
      title: "Rent",
      amountCents: 185_000,
      account: { id: checking.id },
      category: { id: housing.id },
      dates: [{ date: "2026-10-15", paid: true, linkedTransaction: { id: transaction.id, amountCents: 190_000 } }, {}],
    });
    // Nothing on the Due Date itself changes.
    expect({ ...after, dates: [] }).toEqual({ ...before, dates: [] });
  });

  it("keeps another user's paid dates to themselves", async () => {
    const { app, signUp } = await setup();
    const avery = await withRent(app, signUp, "avery@example.com");
    const blake = await withAccount(app, signUp, "blake@example.com");
    const groceries = await created(send(app, "POST", "/api/v1/categories", blake.cookie, { name: "Groceries", type: "expense" }));
    await send(app, "PUT", `/api/v1/due-dates/${avery.rent.id}/paid/2026-10-15`, avery.cookie);

    const res = await send(app, "POST", `/api/v1/due-dates/${avery.rent.id}/paid/2026-10-15/transaction`, blake.cookie, {
      date: "2026-10-20",
      amountCents: 185_000,
      description: "Rent",
      categoryId: groceries.id,
      accountId: blake.checking.id,
    });

    expect(res.status).toBe(404);
    expect(await get(app, blake.cookie, "/api/v1/transactions")).toEqual([]);
  });
});

describe("/api/v1/due-dates authorization", () => {
  it("answers 401 without a session", async () => {
    const { app } = await setup();

    expect((await app.request("/api/v1/due-dates")).status).toBe(401);
    expect((await app.request("/api/v1/due-dates/upcoming")).status).toBe(401);
  });

  it("keeps each user's Due Dates to themselves: another's are not found and can't be changed", async () => {
    const { app, signUp } = await setup();
    const avery = await withAccount(app, signUp, "avery@example.com");
    const blake = await signUp("Blake", "blake@example.com");
    const rent = await created(send(app, "POST", "/api/v1/due-dates", avery.cookie, { title: "Rent", date: "2026-11-01" }));

    expect(await get(app, blake, "/api/v1/due-dates")).toEqual([]);
    expect(await get(app, blake, "/api/v1/due-dates/upcoming")).toEqual([]);
    expect((await send(app, "PATCH", `/api/v1/due-dates/${rent.id}`, blake, { title: "Mine" })).status).toBe(404);
    expect((await send(app, "DELETE", `/api/v1/due-dates/${rent.id}`, blake)).status).toBe(404);
    expect((await send(app, "PATCH", "/api/v1/due-dates/not-an-id", blake, { title: "Mine" })).status).toBe(404);
    expect((await send(app, "PUT", `/api/v1/due-dates/${rent.id}/paid/2026-11-01`, blake)).status).toBe(404);
    expect((await send(app, "PUT", "/api/v1/due-dates/not-an-id/paid/2026-11-01", blake)).status).toBe(404);
    expect(await get(app, avery.cookie, "/api/v1/due-dates")).toMatchObject([{ title: "Rent", dates: [{ paid: false }] }]);
    await send(app, "PUT", `/api/v1/due-dates/${rent.id}/paid/2026-11-01`, avery.cookie);
    expect((await send(app, "DELETE", `/api/v1/due-dates/${rent.id}/paid/2026-11-01`, blake)).status).toBe(404);
    expect(await get(app, avery.cookie, "/api/v1/due-dates")).toMatchObject([{ title: "Rent", dates: [{ paid: true }] }]);
  });

  it("refuses another user's Account", async () => {
    const { app, signUp } = await setup();
    const avery = await withAccount(app, signUp, "avery@example.com");
    const blake = await signUp("Blake", "blake@example.com");
    const own = await created(send(app, "POST", "/api/v1/due-dates", blake, { title: "Rent", date: "2026-11-01" }));

    const added = await send(app, "POST", "/api/v1/due-dates", blake, {
      title: "Rent",
      date: "2026-11-01",
      accountId: avery.checking.id,
    });
    const linked = await send(app, "PATCH", `/api/v1/due-dates/${own.id}`, blake, { accountId: avery.checking.id });

    expect(added.status).toBe(404);
    expect(await added.json()).toEqual({ error: "account_not_found" });
    expect(linked.status).toBe(404);
    expect(await linked.json()).toEqual({ error: "account_not_found" });
  });

  it("answers a missing Due Date with 404 and no message", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const missing = "00000000-0000-4000-8000-000000000000";

    const edited = await send(app, "PATCH", `/api/v1/due-dates/${missing}`, cookie, { title: "Rent" });
    const deleted = await send(app, "DELETE", `/api/v1/due-dates/${missing}`, cookie);

    expect(edited.status).toBe(404);
    expect(await edited.json()).toEqual({ error: "not_found" });
    expect(deleted.status).toBe(404);
    expect(await deleted.json()).toEqual({ error: "not_found" });
  });
});

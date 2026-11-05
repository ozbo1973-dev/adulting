import { createTestDb } from "@adulting/database/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Email } from "./email";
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

  /** Signs up and verifies a user in Denver, returning their session cookie. */
  async function signUp(name: string, email: string) {
    const password = "correct horse battery";
    await post(app, "/api/auth/sign-up/email", { name, email, password });
    await app.request(linkIn(outbox.at(-1)));
    const cookie = cookiesFrom(await post(app, "/api/auth/sign-in/email", { email, password }));
    await send(app, "PATCH", "/api/v1/preferences", cookie, { timeZone: "America/Denver" });
    return cookie;
  }

  return { app, signUp };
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
  return { cookie, checking };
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

    expect(await get(app, cookie, "/api/v1/due-dates")).toEqual([
      {
        id: expect.any(String),
        title: "Estimated tax",
        date: "2026-10-27",
        repeat: null,
        amountCents: null,
        account: null,
        reminderDays: 7,
        nextDate: "2026-10-27",
        // Exactly its 7 days away.
        status: "due_soon",
      },
      {
        id: rent.id,
        title: "Rent",
        date: "2026-01-01",
        repeat: "monthly",
        amountCents: 185_000,
        account: { id: checking.id, name: "Checking" },
        reminderDays: 3,
        nextDate: "2026-11-01",
        status: null,
      },
      // More than a year ahead.
      expect.objectContaining({ title: "Balloon payment", nextDate: "2028-06-01", status: null }),
      // Past, and not repeating: nothing still to come.
      expect.objectContaining({ title: "Old bill", nextDate: null, status: null }),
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

    expect(await get(app, cookie, "/api/v1/due-dates/upcoming")).toEqual([
      { dueDateId: expect.any(String), title: "Card", date: "2026-10-31", amountCents: null, account: null, status: null },
      { dueDateId: expect.any(String), title: "Card", date: "2026-11-30", amountCents: null, account: null, status: null },
      { dueDateId: expect.any(String), title: "Water", date: "2026-11-30", amountCents: 4_500, account: null, status: null },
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

  it("keeps a Due Date when its Account is deleted, dropping only the link", async () => {
    const { app, signUp } = await setup();
    const { cookie, checking } = await withAccount(app, signUp, "avery@example.com");
    await created(send(app, "POST", "/api/v1/due-dates", cookie, { title: "Rent", date: "2026-11-01", accountId: checking.id }));

    expect((await send(app, "DELETE", `/api/v1/accounts/${checking.id}`, cookie)).status).toBe(204);

    expect(await get(app, cookie, "/api/v1/due-dates")).toMatchObject([{ title: "Rent", account: null }]);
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
    expect(await get(app, avery.cookie, "/api/v1/due-dates")).toMatchObject([{ title: "Rent" }]);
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

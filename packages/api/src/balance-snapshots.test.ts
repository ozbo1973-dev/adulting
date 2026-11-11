import { createTestDb } from "@adulting/database/testing";
import { describe, expect, it } from "vitest";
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

  /** Signs up and verifies a user, returning their session cookie. */
  async function signUp(name: string, email: string) {
    const password = "correct horse battery";
    await post(app, "/api/auth/sign-up/email", { name, email, password });
    await app.request(linkIn(outbox.at(-1)));
    return cookiesFrom(await post(app, "/api/auth/sign-in/email", { email, password }));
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

type Created = { id: string };

/** A user with one Collection holding a checking Account and a credit card. */
async function withAccounts(name: string, email: string, { app, signUp }: Awaited<ReturnType<typeof setup>>) {
  const cookie = await signUp(name, email);
  const collection = (await (await send(app, "POST", "/api/v1/collections", cookie, { name: "Personal" })).json()) as Created;
  async function account(accountName: string, type: string) {
    const body = { name: accountName, type, collectionId: collection.id };
    return (await (await send(app, "POST", "/api/v1/accounts", cookie, body)).json()) as Created;
  }
  return { cookie, checking: await account("Checking", "checking"), card: await account("Citi Card", "credit_card") };
}

async function addSnapshot(app: App, cookie: string, body: { accountId: string; date: string; amountCents: number }) {
  return (await (await send(app, "POST", "/api/v1/balance-snapshots", cookie, body)).json()) as Created;
}

async function accountOf(app: App, cookie: string, id: string) {
  return (await send(app, "GET", `/api/v1/accounts/${id}`, cookie)).json();
}

describe("/api/v1/balance-snapshots", () => {
  it("records balances for an Account, shown with the Account newest first", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, card } = await withAccounts("Avery", "avery@example.com", context);

    const res = await send(app, "POST", "/api/v1/balance-snapshots", cookie, {
      accountId: card.id,
      date: "2026-08-01",
      amountCents: 250_000,
    });
    await addSnapshot(app, cookie, { accountId: card.id, date: "2026-09-01", amountCents: 180_050 });

    expect(res.status).toBe(201);
    const august = (await res.json()) as Created;
    expect(august).toEqual({ id: expect.any(String), accountId: card.id, date: "2026-08-01", amountCents: 250_000, baseline: false });
    // A liability's balance stays the positive amount owed.
    expect(await accountOf(app, cookie, card.id)).toEqual({
      id: card.id,
      name: "Citi Card",
      type: "credit_card",
      collectionId: expect.any(String),
      website: null,
      snapshots: [
        { id: expect.any(String), accountId: card.id, date: "2026-09-01", amountCents: 180_050, baseline: false },
        august,
      ],
    });
  });
});

describe("changing Balance Snapshots", () => {
  it("edits a snapshot's date and amount, moves it to another Account, and deletes it", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, card } = await withAccounts("Avery", "avery@example.com", context);
    const snapshot = await addSnapshot(app, cookie, { accountId: checking.id, date: "2026-08-01", amountCents: 5_000 });

    const edited = await send(app, "PATCH", `/api/v1/balance-snapshots/${snapshot.id}`, cookie, {
      date: "2026-08-02",
      amountCents: 6_000,
    });
    const moved = await send(app, "PATCH", `/api/v1/balance-snapshots/${snapshot.id}`, cookie, { accountId: card.id });

    expect(edited.status).toBe(200);
    expect(await edited.json()).toEqual({ id: snapshot.id, accountId: checking.id, date: "2026-08-02", amountCents: 6_000, baseline: false });
    expect(moved.status).toBe(200);
    expect(await accountOf(app, cookie, checking.id)).toMatchObject({ snapshots: [] });
    expect(await accountOf(app, cookie, card.id)).toMatchObject({ snapshots: [{ id: snapshot.id, amountCents: 6_000 }] });

    expect((await send(app, "DELETE", `/api/v1/balance-snapshots/${snapshot.id}`, cookie)).status).toBe(204);
    expect(await accountOf(app, cookie, card.id)).toMatchObject({ snapshots: [] });
  });

  it("allows one balance per Account per date", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, card } = await withAccounts("Avery", "avery@example.com", context);
    await addSnapshot(app, cookie, { accountId: checking.id, date: "2026-08-01", amountCents: 5_000 });
    const september = await addSnapshot(app, cookie, { accountId: checking.id, date: "2026-09-01", amountCents: 7_000 });

    const added = await send(app, "POST", "/api/v1/balance-snapshots", cookie, {
      accountId: checking.id,
      date: "2026-08-01",
      amountCents: 1,
    });
    const edited = await send(app, "PATCH", `/api/v1/balance-snapshots/${september.id}`, cookie, { date: "2026-08-01" });
    const otherAccount = await send(app, "POST", "/api/v1/balance-snapshots", cookie, {
      accountId: card.id,
      date: "2026-08-01",
      amountCents: 1,
    });

    expect(added.status).toBe(409);
    expect(await added.json()).toEqual({
      error: "snapshot_date_taken",
      message: "This account already has a balance for that date. Edit that one instead.",
    });
    expect(edited.status).toBe(409);
    expect(otherAccount.status).toBe(201);
    expect(await accountOf(app, cookie, checking.id)).toMatchObject({
      snapshots: [
        { date: "2026-09-01", amountCents: 7_000 },
        { date: "2026-08-01", amountCents: 5_000 },
      ],
    });
  });

  it("go when their Account is deleted", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking } = await withAccounts("Avery", "avery@example.com", context);
    const snapshot = await addSnapshot(app, cookie, { accountId: checking.id, date: "2026-08-01", amountCents: 5_000 });

    expect((await send(app, "DELETE", `/api/v1/accounts/${checking.id}`, cookie)).status).toBe(204);

    expect((await send(app, "DELETE", `/api/v1/balance-snapshots/${snapshot.id}`, cookie)).status).toBe(404);
  });
});

describe("another user's Accounts and Balance Snapshots", () => {
  async function averyAndBlake() {
    const context = await setup();
    const avery = await withAccounts("Avery", "avery@example.com", context);
    const blake = await withAccounts("Blake", "blake@example.com", context);
    const snapshot = await addSnapshot(context.app, avery.cookie, {
      accountId: avery.checking.id,
      date: "2026-08-01",
      amountCents: 5_000,
    });
    const averysAccount = await accountOf(context.app, avery.cookie, avery.checking.id);
    return { app: context.app, avery, blake, snapshot, averysAccount };
  }

  it("can't be read", async () => {
    const { app, avery, blake } = await averyAndBlake();

    const res = await send(app, "GET", `/api/v1/accounts/${avery.checking.id}`, blake.cookie);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("can't be edited or deleted", async () => {
    const { app, avery, blake, snapshot, averysAccount } = await averyAndBlake();

    const responses = [
      await send(app, "PATCH", `/api/v1/balance-snapshots/${snapshot.id}`, blake.cookie, { amountCents: 1 }),
      await send(app, "DELETE", `/api/v1/balance-snapshots/${snapshot.id}`, blake.cookie),
    ];

    expect(responses.map((res) => res.status)).toEqual([404, 404]);
    expect(await accountOf(app, avery.cookie, avery.checking.id)).toEqual(averysAccount);
  });

  it("can't have snapshots added to, or moved into, them", async () => {
    const { app, avery, blake, averysAccount } = await averyAndBlake();
    const blakes = await addSnapshot(app, blake.cookie, { accountId: blake.card.id, date: "2026-08-01", amountCents: 1 });

    const added = await send(app, "POST", "/api/v1/balance-snapshots", blake.cookie, {
      accountId: avery.checking.id,
      date: "2026-09-01",
      amountCents: 1,
    });
    const moved = await send(app, "PATCH", `/api/v1/balance-snapshots/${blakes.id}`, blake.cookie, {
      accountId: avery.checking.id,
    });

    expect(added.status).toBe(404);
    expect(await added.json()).toEqual({ error: "account_not_found" });
    expect(moved.status).toBe(404);
    expect(await moved.json()).toEqual({ error: "account_not_found" });
    expect(await accountOf(app, avery.cookie, avery.checking.id)).toEqual(averysAccount);
    expect(await accountOf(app, blake.cookie, blake.card.id)).toMatchObject({ snapshots: [{ id: blakes.id }] });
  });

  it("are only for signed-in users", async () => {
    const { app, avery, snapshot } = await averyAndBlake();

    const responses = [
      await send(app, "GET", `/api/v1/accounts/${avery.checking.id}`, ""),
      await send(app, "POST", "/api/v1/balance-snapshots", "", {
        accountId: avery.checking.id,
        date: "2026-09-01",
        amountCents: 1,
      }),
      await send(app, "PATCH", `/api/v1/balance-snapshots/${snapshot.id}`, "", { amountCents: 1 }),
      await send(app, "DELETE", `/api/v1/balance-snapshots/${snapshot.id}`, ""),
    ];

    expect(responses.map((res) => res.status)).toEqual([401, 401, 401, 401]);
  });
});

describe("invalid snapshots", () => {
  async function messagesFrom(res: Response) {
    const body = (await res.json()) as { issues: { message: string }[] };
    return body.issues.map((issue) => issue.message);
  }

  it("explains what's wrong", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking } = await withAccounts("Avery", "avery@example.com", context);

    const blank = await send(app, "POST", "/api/v1/balance-snapshots", cookie, { accountId: "", date: "", amountCents: "" });
    const badValues = await send(app, "POST", "/api/v1/balance-snapshots", cookie, {
      accountId: checking.id,
      date: "2026-02-30",
      amountCents: 12.5,
    });

    expect(blank.status).toBe(400);
    expect(await messagesFrom(blank)).toEqual(["Choose an account", "Enter a date", "Enter an amount in dollars and cents"]);
    expect(await messagesFrom(badValues)).toEqual(["Enter a date", "Enter an amount in dollars and cents"]);
    expect(await accountOf(app, cookie, checking.id)).toMatchObject({ snapshots: [] });
  });

  it("takes a liability's balance only as a positive amount owed", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, card } = await withAccounts("Avery", "avery@example.com", context);
    const overdrawn = await addSnapshot(app, cookie, { accountId: checking.id, date: "2026-08-01", amountCents: -2_000 });

    const added = await send(app, "POST", "/api/v1/balance-snapshots", cookie, {
      accountId: card.id,
      date: "2026-08-01",
      amountCents: -2_000,
    });
    const moved = await send(app, "PATCH", `/api/v1/balance-snapshots/${overdrawn.id}`, cookie, { accountId: card.id });

    expect(added.status).toBe(400);
    expect(await added.json()).toEqual({
      error: "negative_amount_owed",
      message: "Enter what's owed on a liability as a positive amount.",
    });
    expect(moved.status).toBe(400);
    expect(await accountOf(app, cookie, card.id)).toMatchObject({ snapshots: [] });
    expect(await accountOf(app, cookie, checking.id)).toMatchObject({ snapshots: [{ amountCents: -2_000 }] });
  });

  it("treats an id that can't exist as not found", async () => {
    const context = await setup();
    const { cookie } = await withAccounts("Avery", "avery@example.com", context);

    expect((await send(context.app, "GET", "/api/v1/accounts/not-an-id", cookie)).status).toBe(404);
    expect((await send(context.app, "PATCH", "/api/v1/balance-snapshots/not-an-id", cookie, {})).status).toBe(404);
  });
});

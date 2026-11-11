import { schema } from "@adulting/database";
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

  return { app, db, signUp };
}

type Context = Awaited<ReturnType<typeof setup>>;
type App = Context["app"];

function send(app: App, method: string, path: string, cookie: string, body?: unknown) {
  return app.request(path, {
    method,
    headers: { "content-type": "application/json", origin, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function created(res: Response | Promise<Response>) {
  return (await (await res).json()) as { id: string };
}

/** A user with a checking Account, a card and a brokerage Account. */
async function withAccounts(name: string, email: string, { app, signUp }: Context) {
  const cookie = await signUp(name, email);
  const collection = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Personal" }));
  const account = (accountName: string, type: string) =>
    created(send(app, "POST", "/api/v1/accounts", cookie, { name: accountName, type, collectionId: collection.id }));
  return {
    cookie,
    checking: await account("Checking", "checking"),
    card: await account("Card", "credit_card"),
    brokerage: await account("Brokerage", "investment"),
  };
}

function saveBaseline(app: App, cookie: string, body: unknown) {
  return send(app, "PUT", "/api/v1/baseline", cookie, body);
}

async function snapshotsOf(app: App, cookie: string, accountId: string) {
  const res = await send(app, "GET", `/api/v1/accounts/${accountId}`, cookie);
  return ((await res.json()) as { snapshots: unknown[] }).snapshots;
}

describe("baseline", () => {
  it("saves the Baseline's totals and Dec 31 balances, telling an Account with no balance from one of 0", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, card, brokerage } = await withAccounts("Avery", "avery@example.com", context);

    const res = await saveBaseline(app, cookie, {
      startMonth: "2025-08",
      incomeCents: 2_000_000,
      expenseCents: 1_800_000,
      balances: [
        { accountId: checking.id, amountCents: 450_000 },
        { accountId: brokerage.id, amountCents: 0 },
      ],
    });

    expect(res.status).toBe(200);
    const expected = {
      startMonth: "2025-08",
      year: "2025",
      label: "2025 (Aug–Dec)",
      incomeCents: 2_000_000,
      expenseCents: 1_800_000,
      balances: [
        { accountId: checking.id, amountCents: 450_000 },
        { accountId: brokerage.id, amountCents: 0 },
      ],
    };
    expect(await res.json()).toEqual(expected);
    expect(await (await send(app, "GET", "/api/v1/baseline", cookie)).json()).toEqual(expected);
    expect(await snapshotsOf(app, cookie, checking.id)).toEqual([
      { id: expect.any(String), accountId: checking.id, date: "2025-12-31", amountCents: 450_000, baseline: true },
    ]);
    expect(await snapshotsOf(app, cookie, brokerage.id)).toMatchObject([{ date: "2025-12-31", amountCents: 0, baseline: true }]);
    expect(await snapshotsOf(app, cookie, card.id)).toEqual([]);
  });

  it("must end before the first Budget Month", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie } = await withAccounts("Avery", "avery@example.com", context);
    await send(app, "POST", "/api/v1/budget-months", cookie, { month: "2026-03" });
    const totals = { incomeCents: 0, expenseCents: 0, balances: [] };

    const overlapping = await saveBaseline(app, cookie, { startMonth: "2026-01", ...totals });

    expect(overlapping.status).toBe(409);
    expect(await overlapping.json()).toMatchObject({ error: "baseline_overlaps_budget" });
    expect((await send(app, "GET", "/api/v1/baseline", cookie)).status).toBe(404);
    expect((await saveBaseline(app, cookie, { startMonth: "2025-01", ...totals })).status).toBe(200);
  });

  it("keeps a Budget Month in or before its year from being started, until it is moved to an earlier year or removed", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie } = await withAccounts("Avery", "avery@example.com", context);
    await saveBaseline(app, cookie, { startMonth: "2025-08", incomeCents: 0, expenseCents: 0, balances: [] });
    const startMonth = (month: string) => send(app, "POST", "/api/v1/budget-months", cookie, { month });

    const inside = await startMonth("2025-12");
    expect(inside.status).toBe(409);
    expect(await inside.json()).toMatchObject({ error: "month_in_baseline" });
    expect((await startMonth("2024-06")).status).toBe(409);
    expect((await startMonth("2026-01")).status).toBe(201);

    await saveBaseline(app, cookie, { startMonth: "2024-01", incomeCents: 0, expenseCents: 0, balances: [] });
    expect((await startMonth("2025-12")).status).toBe(201);
    expect((await startMonth("2024-12")).status).toBe(409);

    await send(app, "DELETE", "/api/v1/baseline", cookie);
    expect((await startMonth("2024-12")).status).toBe(201);
  });

  it("is edited and moved whole: an Account left out loses its Baseline balance, and the rest close on the new Dec 31", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, card } = await withAccounts("Avery", "avery@example.com", context);
    await saveBaseline(app, cookie, {
      startMonth: "2025-01",
      incomeCents: 100,
      expenseCents: 50,
      balances: [
        { accountId: checking.id, amountCents: 450_000 },
        { accountId: card.id, amountCents: 30_000 },
      ],
    });

    const moved = await saveBaseline(app, cookie, {
      startMonth: "2024-10",
      incomeCents: 200,
      expenseCents: 75,
      balances: [{ accountId: card.id, amountCents: 20_000 }],
    });

    expect(await moved.json()).toEqual({
      startMonth: "2024-10",
      year: "2024",
      label: "2024 (Oct–Dec)",
      incomeCents: 200,
      expenseCents: 75,
      balances: [{ accountId: card.id, amountCents: 20_000 }],
    });
    expect(await snapshotsOf(app, cookie, checking.id)).toEqual([]);
    expect(await snapshotsOf(app, cookie, card.id)).toMatchObject([{ date: "2024-12-31", amountCents: 20_000, baseline: true }]);
  });

  it("is removed with its balances, leaving the Account's own snapshots", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking } = await withAccounts("Avery", "avery@example.com", context);
    await send(app, "POST", "/api/v1/balance-snapshots", cookie, { accountId: checking.id, date: "2026-01-31", amountCents: 1 });
    await saveBaseline(app, cookie, {
      startMonth: "2025-01",
      incomeCents: 0,
      expenseCents: 0,
      balances: [{ accountId: checking.id, amountCents: 450_000 }],
    });

    expect((await send(app, "DELETE", "/api/v1/baseline", cookie)).status).toBe(204);

    expect((await send(app, "GET", "/api/v1/baseline", cookie)).status).toBe(404);
    expect(await snapshotsOf(app, cookie, checking.id)).toMatchObject([{ date: "2026-01-31", baseline: false }]);
    expect((await send(app, "DELETE", "/api/v1/baseline", cookie)).status).toBe(404);
  });

  it("keeps its balances from being changed or deleted as ordinary snapshots", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking } = await withAccounts("Avery", "avery@example.com", context);
    await saveBaseline(app, cookie, {
      startMonth: "2025-01",
      incomeCents: 0,
      expenseCents: 0,
      balances: [{ accountId: checking.id, amountCents: 450_000 }],
    });
    const [{ id }] = (await snapshotsOf(app, cookie, checking.id)) as [{ id: string }];

    const edited = await send(app, "PATCH", `/api/v1/balance-snapshots/${id}`, cookie, { amountCents: 1 });
    const deleted = await send(app, "DELETE", `/api/v1/balance-snapshots/${id}`, cookie);

    expect([edited.status, deleted.status]).toEqual([409, 409]);
    expect(await deleted.json()).toMatchObject({ error: "baseline_balance" });
    expect(await snapshotsOf(app, cookie, checking.id)).toMatchObject([{ amountCents: 450_000, baseline: true }]);
  });

  it("refuses another user's Account, a negative amount owed, and an Account with its own Dec 31 balance", async () => {
    const context = await setup();
    const { app } = context;
    const avery = await withAccounts("Avery", "avery@example.com", context);
    const blake = await withAccounts("Blake", "blake@example.com", context);
    await send(app, "POST", "/api/v1/balance-snapshots", avery.cookie, {
      accountId: avery.checking.id,
      date: "2025-12-31",
      amountCents: 1,
    });
    const withBalance = (accountId: string, amountCents: number) =>
      saveBaseline(app, avery.cookie, { startMonth: "2025-01", incomeCents: 0, expenseCents: 0, balances: [{ accountId, amountCents }] });

    const results = [
      await withBalance(blake.checking.id, 1),
      await withBalance(avery.card.id, -1),
      await withBalance(avery.checking.id, 1),
    ];

    expect(results.map((res) => res.status)).toEqual([404, 400, 409]);
    expect(await results[2]!.json()).toMatchObject({ error: "baseline_date_taken" });
    expect((await send(app, "GET", "/api/v1/baseline", avery.cookie)).status).toBe(404);
    expect((await send(app, "GET", "/api/v1/baseline", blake.cookie)).status).toBe(404);
  });

  it("is deleted with its Household", async () => {
    const context = await setup();
    const { app, db } = context;
    const { cookie, checking } = await withAccounts("Avery", "avery@example.com", context);
    await saveBaseline(app, cookie, {
      startMonth: "2025-01",
      incomeCents: 0,
      expenseCents: 0,
      balances: [{ accountId: checking.id, amountCents: 450_000 }],
    });

    await db.delete(schema.household);

    expect(await db.select().from(schema.baseline)).toEqual([]);
    expect(await db.select().from(schema.balanceSnapshot)).toEqual([]);
  });
});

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

/** A user with a checking Account and a card, a Salary and a Rent Category, and Budget Months `months`. */
async function withBudget(name: string, email: string, { app, signUp }: Context, months: string[]) {
  const cookie = await signUp(name, email);
  const collection = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Personal" }));
  const account = (accountName: string, type: string) =>
    created(send(app, "POST", "/api/v1/accounts", cookie, { name: accountName, type, collectionId: collection.id }));
  const category = (categoryName: string, type: string) =>
    created(send(app, "POST", "/api/v1/categories", cookie, { name: categoryName, type }));
  const checking = await account("Checking", "checking");
  const card = await account("Card", "credit_card");
  const salary = await category("Salary", "income");
  const rent = await category("Rent", "expense");
  for (const month of months) await send(app, "POST", "/api/v1/budget-months", cookie, { month });
  return { cookie, checking, card, salary, rent };
}

function snapshot(app: App, cookie: string, accountId: string, date: string, amountCents: number) {
  return send(app, "POST", "/api/v1/balance-snapshots", cookie, { accountId, date, amountCents });
}

function plan(app: App, cookie: string, month: string, categoryId: string, plannedCents: number) {
  return send(app, "PUT", `/api/v1/budget-months/${month}/categories/${categoryId}`, cookie, { plannedCents });
}

function transaction(app: App, cookie: string, accountId: string, categoryId: string, date: string, amountCents: number) {
  return send(app, "POST", "/api/v1/transactions", cookie, {
    accountId,
    categoryId,
    date,
    amountCents,
    description: "Test",
  });
}

async function yearTotalsOf(app: App, cookie: string, query: string) {
  const res = await send(app, "GET", `/api/v1/year-totals${query}`, cookie);
  return { status: res.status, body: await res.json() };
}

describe("year totals", () => {
  it("sums the year's plans and Transactions, and moves each Account from the prior year's last snapshot", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, card, salary, rent } = await withBudget("Avery", "avery@example.com", context, [
      "2026-11",
      "2026-12",
      "2027-01",
    ]);
    await plan(app, cookie, "2026-11", salary.id, 500_000);
    await plan(app, cookie, "2026-12", salary.id, 550_000);
    await plan(app, cookie, "2026-12", rent.id, 200_000);
    // Not in 2026.
    await plan(app, cookie, "2027-01", salary.id, 999_999);
    await transaction(app, cookie, checking.id, salary.id, "2026-11-15", 500_000);
    await transaction(app, cookie, checking.id, salary.id, "2026-12-15", 560_000);
    await transaction(app, cookie, checking.id, rent.id, "2026-12-01", 200_000);
    await transaction(app, cookie, checking.id, rent.id, "2027-01-01", 200_000);
    await snapshot(app, cookie, checking.id, "2025-12-31", 100_000);
    await snapshot(app, cookie, checking.id, "2026-12-31", 960_000);
    await snapshot(app, cookie, checking.id, "2027-01-31", 1);
    // First recorded during 2026.
    await snapshot(app, cookie, card.id, "2026-11-01", 80_000);
    await snapshot(app, cookie, card.id, "2026-12-01", 50_000);

    const { status, body } = await yearTotalsOf(app, cookie, "?year=2026");

    expect(status).toBe(200);
    expect(body).toMatchObject({
      year: "2026",
      label: "2026 (Nov–Dec)",
      months: ["2026-11", "2026-12"],
      cashFlow: { incomeCents: 1_060_000, expenseCents: 200_000, savingsCents: 860_000 },
      categories: {
        income: { lines: [{ id: salary.id, plannedCents: 1_050_000, actualCents: 1_060_000 }] },
        expense: { lines: [{ id: rent.id, plannedCents: 200_000, actualCents: 200_000 }] },
      },
      balances: {
        accounts: [
          { id: checking.id, balanceCents: 960_000, changeCents: 860_000, sinceDate: "2025-12-31" },
          { id: card.id, balanceCents: 50_000, changeCents: -30_000, sinceDate: "2026-11-01" },
        ],
        types: [
          { type: "checking", balanceCents: 960_000, changeCents: 860_000 },
          { type: "credit_card", balanceCents: 50_000, changeCents: -30_000 },
        ],
        netWorthCents: 910_000,
        change: { netWorthCents: 890_000 },
      },
    });
  });

  it("counts only Transactions in the months the year's Budget Months cover, as a partial year has no figures before it", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, salary } = await withBudget("Avery", "avery@example.com", context, ["2026-10", "2026-12"]);
    // Before the first Budget Month.
    await transaction(app, cookie, checking.id, salary.id, "2026-09-30", 999_999);
    // Between Budget Months, so covered.
    await transaction(app, cookie, checking.id, salary.id, "2026-11-15", 500_000);
    await transaction(app, cookie, checking.id, salary.id, "2026-12-31", 100_000);

    const { body } = await yearTotalsOf(app, cookie, "?year=2026");

    expect(body).toMatchObject({ label: "2026 (Oct–Dec)", cashFlow: { incomeCents: 600_000 } });
  });

  it("is not found for a year without Budget Months", async () => {
    const context = await setup();
    const { cookie } = await withBudget("Avery", "avery@example.com", context, ["2026-10"]);

    expect((await yearTotalsOf(context.app, cookie, "?year=2025")).status).toBe(404);
  });

  it("needs a well-formed year", async () => {
    const context = await setup();
    const { cookie } = await withBudget("Avery", "avery@example.com", context, ["2026-10"]);

    expect((await yearTotalsOf(context.app, cookie, "")).status).toBe(400);
    expect((await yearTotalsOf(context.app, cookie, "?year=26")).status).toBe(400);
  });

  it("keeps another user's months, Transactions and balances out of view", async () => {
    const context = await setup();
    const { app } = context;
    const avery = await withBudget("Avery", "avery@example.com", context, ["2026-10"]);
    const blake = await withBudget("Blake", "blake@example.com", context, ["2026-10"]);
    await plan(app, blake.cookie, "2026-10", blake.salary.id, 500_000);
    await transaction(app, blake.cookie, blake.checking.id, blake.salary.id, "2026-10-01", 500_000);
    await snapshot(app, blake.cookie, blake.checking.id, "2026-10-01", 100_000);

    const { body } = await yearTotalsOf(app, avery.cookie, "?year=2026");

    expect(body).toMatchObject({
      cashFlow: { incomeCents: 0, expenseCents: 0 },
      categories: { income: { plannedCents: 0, actualCents: 0, lines: [{ id: avery.salary.id }] } },
      balances: { accounts: [{ id: avery.checking.id, balanceCents: null }, { id: avery.card.id }], netWorthCents: 0 },
    });
  });

  it("compares the first year with the Baseline and changes its Accounts from their Baseline balances", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, card, salary } = await withBudget("Avery", "avery@example.com", context, ["2026-10", "2026-12", "2027-01"]);
    await send(app, "PUT", "/api/v1/baseline", cookie, {
      startMonth: "2024-08",
      incomeCents: 2_000_000,
      expenseCents: 1_700_000,
      balances: [{ accountId: checking.id, amountCents: 300_000 }],
    });
    await transaction(app, cookie, checking.id, salary.id, "2026-10-15", 500_000);
    await snapshot(app, cookie, checking.id, "2026-12-31", 800_000);
    // Left out of the Baseline, so it changes from its first snapshot.
    await snapshot(app, cookie, card.id, "2026-10-01", 40_000);
    await snapshot(app, cookie, card.id, "2026-12-01", 10_000);

    const first = await yearTotalsOf(app, cookie, "?year=2026");
    const later = await yearTotalsOf(app, cookie, "?year=2027");

    expect(first.body).toMatchObject({
      label: "2026 (Oct–Dec)",
      cashFlow: { incomeCents: 500_000 },
      comparison: {
        label: "2024 (Aug–Dec)",
        cashFlow: { incomeCents: 2_000_000, expenseCents: 1_700_000, savingsCents: 300_000 },
      },
      balances: {
        accounts: [
          { id: checking.id, changeCents: 500_000, sinceDate: "2024-12-31", sinceBaseline: true },
          { id: card.id, changeCents: -30_000, sinceDate: "2026-10-01", sinceBaseline: false },
        ],
      },
    });
    // Only the first year follows the Baseline.
    expect(later.body).toMatchObject({ comparison: null });
  });

  it("lists an archived Category, marked, only in a year it has a non-zero planned amount or Transactions", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, rent } = await withBudget("Avery", "avery@example.com", context, ["2026-12", "2027-01"]);
    await plan(app, cookie, "2026-12", rent.id, 1_500);
    // Planned only at zero in 2027.
    await plan(app, cookie, "2027-01", rent.id, 0);
    await send(app, "PATCH", `/api/v1/categories/${rent.id}`, cookie, { archived: true });

    const in2026 = (await yearTotalsOf(app, cookie, "?year=2026")).body;
    const in2027 = (await yearTotalsOf(app, cookie, "?year=2027")).body;

    expect(in2026).toMatchObject({ categories: { expense: { lines: [{ id: rent.id, archived: true, plannedCents: 1_500 }] } } });
    expect(in2027).toMatchObject({ categories: { expense: { lines: [], plannedCents: 0, actualCents: 0 } } });
  });

  it("needs a session", async () => {
    const { app } = await setup();

    expect((await app.request("/api/v1/year-totals?year=2026")).status).toBe(401);
  });
});

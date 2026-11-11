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

async function created(res: Response | Promise<Response>) {
  return (await (await res).json()) as Created;
}

/**
 * A user with October 2026 started and two Collections: Personal (checking, savings and a brokerage
 * account) and Rental (checking); a salary and a rent Category.
 */
async function withBudget(name: string, email: string, { app, signUp }: Awaited<ReturnType<typeof setup>>) {
  const cookie = await signUp(name, email);
  const personal = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Personal" }));
  const rental = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Rental" }));
  const account = (accountName: string, type: string, collectionId = personal.id) =>
    created(send(app, "POST", "/api/v1/accounts", cookie, { name: accountName, type, collectionId }));
  const category = (categoryName: string, type: string) =>
    created(send(app, "POST", "/api/v1/categories", cookie, { name: categoryName, type }));
  await send(app, "POST", "/api/v1/budget-months", cookie, { month: "2026-10" });
  return {
    cookie,
    personal,
    rental,
    checking: await account("Checking", "checking"),
    savings: await account("Savings", "savings"),
    brokerage: await account("Brokerage", "investment"),
    rentalChecking: await account("Rental Checking", "checking", rental.id),
    salary: await category("Salary", "income"),
    rent: await category("Rent", "expense"),
  };
}

function snapshot(app: App, cookie: string, accountId: string, date: string, amountCents: number) {
  return send(app, "POST", "/api/v1/balance-snapshots", cookie, { accountId, date, amountCents });
}

function transaction(app: App, cookie: string, accountId: string, categoryId: string, date: string, amountCents: number) {
  return send(app, "POST", "/api/v1/transactions", cookie, { accountId, categoryId, date, amountCents, description: "Entry" });
}

function transfer(app: App, cookie: string, fromAccountId: string, toAccountId: string, date: string, amountCents: number) {
  return send(app, "POST", "/api/v1/transfers", cookie, { fromAccountId, toAccountId, date, amountCents });
}

async function summaryOf(app: App, cookie: string, month: string, query = "") {
  const res = await send(app, "GET", `/api/v1/budget-months/${month}/summary${query}`, cookie);
  return { status: res.status, body: await res.json() };
}

describe("a Budget Month's summary", () => {
  it("adds up the whole Budget's cash Accounts, netting out Transfers between them", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, savings, brokerage, rentalChecking, salary, rent } = await withBudget(
      "Avery",
      "avery@example.com",
      context,
    );
    await snapshot(app, cookie, checking.id, "2026-10-01", 100_000);
    await snapshot(app, cookie, rentalChecking.id, "2026-10-01", 50_000);
    // Not cash, so not in the budget's balances.
    await snapshot(app, cookie, brokerage.id, "2026-10-01", 9_000_000);
    await transaction(app, cookie, checking.id, salary.id, "2026-10-02", 600_000);
    await transaction(app, cookie, rentalChecking.id, rent.id, "2026-10-05", 180_000);
    await transfer(app, cookie, checking.id, rentalChecking.id, "2026-10-06", 40_000);
    await transfer(app, cookie, checking.id, brokerage.id, "2026-10-07", 20_000);

    const { status, body } = await summaryOf(app, cookie, "2026-10");

    expect(status).toBe(200);
    expect(body).toEqual({
      startingCents: 150_000,
      accounts: [
        { id: checking.id, name: "Checking", startingCents: 100_000, startingBaseline: false },
        { id: savings.id, name: "Savings", startingCents: null, startingBaseline: false },
        { id: rentalChecking.id, name: "Rental Checking", startingCents: 50_000, startingBaseline: false },
      ],
      incomeCents: 600_000,
      expenseCents: 180_000,
      savingsCents: 420_000,
      transfersInCents: 0,
      transfersOutCents: 20_000,
      netTransfersCents: -20_000,
      endingCents: 550_000,
    });
  });

  it("marks a starting balance carried forward from the Baseline's Dec 31 balance", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, rentalChecking } = await withBudget("Avery", "avery@example.com", context);
    await send(app, "PUT", "/api/v1/baseline", cookie, {
      startMonth: "2025-01",
      incomeCents: 0,
      expenseCents: 0,
      balances: [
        { accountId: checking.id, amountCents: 450_000 },
        { accountId: rentalChecking.id, amountCents: 10_000 },
      ],
    });
    await snapshot(app, cookie, rentalChecking.id, "2026-10-01", 50_000);

    const { body } = await summaryOf(app, cookie, "2026-10");

    expect(body).toMatchObject({
      startingCents: 500_000,
      accounts: [
        { id: checking.id, startingCents: 450_000, startingBaseline: true },
        { startingCents: null, startingBaseline: false },
        { id: rentalChecking.id, startingCents: 50_000, startingBaseline: false },
      ],
    });
  });

  it("narrows every figure to one Collection, showing Transfers across Collections as in and out", async () => {
    const context = await setup();
    const { app } = context;
    const budget = await withBudget("Avery", "avery@example.com", context);
    const { cookie, personal, rental, checking, savings, rentalChecking, salary, rent } = budget;
    await snapshot(app, cookie, checking.id, "2026-10-01", 100_000);
    await snapshot(app, cookie, savings.id, "2026-10-01", 300_000);
    await snapshot(app, cookie, rentalChecking.id, "2026-10-01", 50_000);
    await transaction(app, cookie, checking.id, salary.id, "2026-10-02", 600_000);
    await transaction(app, cookie, rentalChecking.id, rent.id, "2026-10-05", 180_000);
    await transfer(app, cookie, checking.id, rentalChecking.id, "2026-10-06", 40_000);
    await transfer(app, cookie, rentalChecking.id, savings.id, "2026-10-20", 15_000);
    await transfer(app, cookie, checking.id, savings.id, "2026-10-21", 5_000);

    const personalView = await summaryOf(app, cookie, "2026-10", `?collectionId=${personal.id}`);
    const rentalView = await summaryOf(app, cookie, "2026-10", `?collectionId=${rental.id}`);
    const combined = await summaryOf(app, cookie, "2026-10");

    expect(personalView.body).toMatchObject({
      startingCents: 400_000,
      incomeCents: 600_000,
      expenseCents: 0,
      transfersInCents: 15_000,
      transfersOutCents: 40_000,
      endingCents: 975_000,
    });
    expect(rentalView.body).toMatchObject({
      startingCents: 50_000,
      accounts: [{ id: rentalChecking.id, name: "Rental Checking", startingCents: 50_000 }],
      incomeCents: 0,
      expenseCents: 180_000,
      transfersInCents: 40_000,
      transfersOutCents: 15_000,
      endingCents: -105_000,
    });
    // The two views add up to the whole Budget, where the Transfers between them net to zero.
    expect(combined.body).toMatchObject({
      startingCents: 450_000,
      transfersInCents: 0,
      transfersOutCents: 0,
      netTransfersCents: 0,
      endingCents: 870_000,
    });
  });

  it("carries a balance forward from an older snapshot through the months since", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, rentalChecking, salary, rent } = await withBudget("Avery", "avery@example.com", context);
    await snapshot(app, cookie, checking.id, "2026-08-01", 100_000);
    await transaction(app, cookie, checking.id, salary.id, "2026-08-15", 50_000);
    await transaction(app, cookie, checking.id, rent.id, "2026-09-03", 20_000);
    await transfer(app, cookie, checking.id, rentalChecking.id, "2026-09-30", 5_000);
    // Before the snapshot: already in it.
    await transaction(app, cookie, checking.id, rent.id, "2026-07-31", 99_999);

    const { body } = await summaryOf(app, cookie, "2026-10");

    expect(body).toMatchObject({ startingCents: 125_000, accounts: [{ id: checking.id, startingCents: 125_000 }, {}, {}] });
  });

  it("has no starting balance until a cash Account has a snapshot", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, salary } = await withBudget("Avery", "avery@example.com", context);
    await transaction(app, cookie, checking.id, salary.id, "2026-10-02", 10_000);

    const { body } = await summaryOf(app, cookie, "2026-10");

    expect(body).toMatchObject({ startingCents: null, incomeCents: 10_000, endingCents: null });
  });

  it("is only for a month the user has started", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie } = await withBudget("Avery", "avery@example.com", context);
    const blake = await context.signUp("Blake", "blake@example.com");
    await send(app, "POST", "/api/v1/budget-months", blake, { month: "2026-11" });

    expect((await summaryOf(app, cookie, "2026-11")).status).toBe(404);
    expect((await summaryOf(app, cookie, "2026-13")).status).toBe(404);
    expect((await summaryOf(app, cookie, "2026-10", "?collectionId=personal")).status).toBe(400);
  });

  it("keeps another user's Collection and money out of view", async () => {
    const context = await setup();
    const { app } = context;
    const avery = await withBudget("Avery", "avery@example.com", context);
    const blake = await withBudget("Blake", "blake@example.com", context);
    await snapshot(app, blake.cookie, blake.checking.id, "2026-10-01", 100_000);
    await transaction(app, blake.cookie, blake.checking.id, blake.salary.id, "2026-10-02", 10_000);

    const own = await summaryOf(app, avery.cookie, "2026-10");
    const theirs = await summaryOf(app, avery.cookie, "2026-10", `?collectionId=${blake.personal.id}`);

    expect(own.body).toMatchObject({ startingCents: null, incomeCents: 0 });
    expect(theirs.body).toMatchObject({ startingCents: null, accounts: [], incomeCents: 0 });
  });
});

describe("a Budget Month's actuals in one Collection", () => {
  it("count only that Collection's Transactions", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, rental, checking, rentalChecking, rent } = await withBudget("Avery", "avery@example.com", context);
    await transaction(app, cookie, checking.id, rent.id, "2026-10-05", 200_000);
    await transaction(app, cookie, rentalChecking.id, rent.id, "2026-10-05", 180_000);

    const res = await send(app, "GET", `/api/v1/budget-months/2026-10?collectionId=${rental.id}`, cookie);
    const whole = await send(app, "GET", "/api/v1/budget-months/2026-10", cookie);

    expect(await res.json()).toMatchObject({ actuals: [{ categoryId: rent.id, actualCents: 180_000 }] });
    expect(await whole.json()).toMatchObject({ actuals: [{ categoryId: rent.id, actualCents: 380_000 }] });
  });
});

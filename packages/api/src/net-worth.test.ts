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

async function created(res: Response | Promise<Response>) {
  return (await (await res).json()) as { id: string };
}

/** A user with two Collections: Personal (checking, a brokerage account and a card) and Rental (a mortgage). */
async function withAccounts(name: string, email: string, { app, signUp }: Awaited<ReturnType<typeof setup>>) {
  const cookie = await signUp(name, email);
  const personal = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Personal" }));
  const rental = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Rental" }));
  const account = (accountName: string, type: string, collectionId = personal.id) =>
    created(send(app, "POST", "/api/v1/accounts", cookie, { name: accountName, type, collectionId }));
  return {
    cookie,
    personal,
    rental,
    checking: await account("Checking", "checking"),
    brokerage: await account("Brokerage", "investment"),
    card: await account("Card", "credit_card"),
    mortgage: await account("Rental Mortgage", "mortgage", rental.id),
  };
}

function snapshot(app: App, cookie: string, accountId: string, date: string, amountCents: number) {
  return send(app, "POST", "/api/v1/balance-snapshots", cookie, { accountId, date, amountCents });
}

async function netWorthOf(app: App, cookie: string, query: string) {
  const res = await send(app, "GET", `/api/v1/net-worth${query}`, cookie);
  return { status: res.status, body: await res.json() };
}

describe("net worth", () => {
  it("is the month's ending balances of every Account, with debt subtracted and its change since last month", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, brokerage, card, mortgage } = await withAccounts("Avery", "avery@example.com", context);
    await snapshot(app, cookie, checking.id, "2026-09-01", 100_000);
    await snapshot(app, cookie, checking.id, "2026-10-01", 120_000);
    // After October, so not in it.
    await snapshot(app, cookie, checking.id, "2026-11-01", 999_999);
    await snapshot(app, cookie, brokerage.id, "2026-03-01", 5_000_000);
    await snapshot(app, cookie, card.id, "2026-09-30", 80_000);
    await snapshot(app, cookie, card.id, "2026-10-31", 50_000);
    await snapshot(app, cookie, mortgage.id, "2026-10-15", 20_000_000);

    const { status, body } = await netWorthOf(app, cookie, "?month=2026-10");

    expect(status).toBe(200);
    expect(body).toEqual({
      assetsCents: 5_120_000,
      debtCents: 20_050_000,
      netWorthCents: -14_930_000,
      accounts: [
        {
          id: checking.id,
          name: "Checking",
          type: "checking",
          balanceCents: 120_000,
          date: "2026-10-01",
          baseline: false,
          changeCents: 20_000,
          sinceDate: "2026-09-01",
          sinceBaseline: false,
        },
        // No snapshot since March: carried forward, unchanged.
        {
          id: brokerage.id,
          name: "Brokerage",
          type: "investment",
          balanceCents: 5_000_000,
          date: "2026-03-01",
          baseline: false,
          changeCents: 0,
          sinceDate: "2026-03-01",
          sinceBaseline: false,
        },
        {
          id: card.id,
          name: "Card",
          type: "credit_card",
          balanceCents: 50_000,
          date: "2026-10-31",
          baseline: false,
          changeCents: -30_000,
          sinceDate: "2026-09-30",
          sinceBaseline: false,
        },
        // First recorded in October.
        {
          id: mortgage.id,
          name: "Rental Mortgage",
          type: "mortgage",
          balanceCents: 20_000_000,
          date: "2026-10-15",
          baseline: false,
          changeCents: 0,
          sinceDate: "2026-10-15",
          sinceBaseline: false,
        },
      ],
      change: { assetsCents: 20_000, debtCents: -30_000, netWorthCents: 50_000 },
    });
  });

  it("narrows to one Collection's Accounts", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, rental, checking, mortgage } = await withAccounts("Avery", "avery@example.com", context);
    await snapshot(app, cookie, checking.id, "2026-10-01", 120_000);
    await snapshot(app, cookie, mortgage.id, "2026-10-15", 20_000_000);

    const { body } = await netWorthOf(app, cookie, `?month=2026-10&collectionId=${rental.id}`);

    expect(body).toMatchObject({
      assetsCents: 0,
      debtCents: 20_000_000,
      netWorthCents: -20_000_000,
      accounts: [{ id: mortgage.id }],
    });
  });

  it("needs a month, and a well-formed Collection", async () => {
    const context = await setup();
    const { cookie } = await withAccounts("Avery", "avery@example.com", context);

    expect((await netWorthOf(context.app, cookie, "")).status).toBe(400);
    expect((await netWorthOf(context.app, cookie, "?month=2026-13")).status).toBe(400);
    expect((await netWorthOf(context.app, cookie, "?month=2026-10&collectionId=personal")).status).toBe(400);
  });

  it("keeps another user's Accounts and balances out of view", async () => {
    const context = await setup();
    const { app } = context;
    const avery = await withAccounts("Avery", "avery@example.com", context);
    const blake = await withAccounts("Blake", "blake@example.com", context);
    await snapshot(app, blake.cookie, blake.checking.id, "2026-10-01", 100_000);

    const own = await netWorthOf(app, avery.cookie, "?month=2026-10");
    const theirs = await netWorthOf(app, avery.cookie, `?month=2026-10&collectionId=${blake.personal.id}`);

    expect(own.body).toMatchObject({ assetsCents: 0, accounts: [{ balanceCents: null }, {}, {}, {}] });
    expect(theirs.body).toMatchObject({ assetsCents: 0, accounts: [] });
  });
});

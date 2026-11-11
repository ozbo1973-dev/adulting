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

/** A user with a checking account and a brokerage account in Personal, and a 401(k) and a policy in Rental. */
async function withAccounts(name: string, email: string, { app, signUp }: Awaited<ReturnType<typeof setup>>) {
  const cookie = await signUp(name, email);
  const personal = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Personal" }));
  const rental = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Rental" }));
  const account = (accountName: string, type: string, collectionId = personal.id) =>
    created(send(app, "POST", "/api/v1/accounts", cookie, { name: accountName, type, collectionId }));
  return {
    cookie,
    checking: await account("Checking", "checking"),
    brokerage: await account("Brokerage", "investment"),
    retirement: await account("401(k)", "retirement", rental.id),
    policy: await account("Policy", "insurance", rental.id),
  };
}

function snapshot(app: App, cookie: string, accountId: string, date: string, amountCents: number) {
  return send(app, "POST", "/api/v1/balance-snapshots", cookie, { accountId, date, amountCents });
}

async function investmentsOf(app: App, cookie: string, query: string) {
  const res = await send(app, "GET", `/api/v1/investments${query}`, cookie);
  return { status: res.status, body: await res.json() };
}

describe("investments", () => {
  it("is every Investment, Retirement and Insurance Account's latest balance and change, by type", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, brokerage, retirement, policy } = await withAccounts("Avery", "avery@example.com", context);
    // Not in view: a cash Account.
    await snapshot(app, cookie, checking.id, "2026-10-01", 120_000);
    await snapshot(app, cookie, brokerage.id, "2026-06-30", 2_000_000);
    await snapshot(app, cookie, brokerage.id, "2026-09-30", 2_250_000);
    // After the date, so not in view.
    await snapshot(app, cookie, brokerage.id, "2026-12-31", 9_999_999);
    await snapshot(app, cookie, retirement.id, "2026-03-31", 10_000_000);

    const { status, body } = await investmentsOf(app, cookie, "?date=2026-10-18");

    expect(status).toBe(200);
    expect(body).toEqual({
      totalCents: 12_250_000,
      changeCents: 250_000,
      types: [
        {
          type: "investment",
          totalCents: 2_250_000,
          changeCents: 250_000,
          accounts: [
            {
              id: brokerage.id,
              name: "Brokerage",
              type: "investment",
              balanceCents: 2_250_000,
              date: "2026-09-30",
              baseline: false,
              previousDate: "2026-06-30",
              previousBaseline: false,
              changeCents: 250_000,
            },
          ],
        },
        {
          type: "retirement",
          totalCents: 10_000_000,
          changeCents: null,
          accounts: [
            {
              id: retirement.id,
              name: "401(k)",
              type: "retirement",
              balanceCents: 10_000_000,
              date: "2026-03-31",
              baseline: false,
              previousDate: null,
              previousBaseline: false,
              changeCents: null,
            },
          ],
        },
        {
          type: "insurance",
          totalCents: 0,
          changeCents: null,
          accounts: [
            {
              id: policy.id,
              name: "Policy",
              type: "insurance",
              balanceCents: null,
              date: null,
              baseline: false,
              previousDate: null,
              previousBaseline: false,
              changeCents: null,
            },
          ],
        },
      ],
    });
  });

  it("needs a well-formed date", async () => {
    const context = await setup();
    const { cookie } = await withAccounts("Avery", "avery@example.com", context);

    expect((await investmentsOf(context.app, cookie, "")).status).toBe(400);
    expect((await investmentsOf(context.app, cookie, "?date=2026-10")).status).toBe(400);
  });

  it("keeps another user's Accounts and balances out of view", async () => {
    const context = await setup();
    const { app } = context;
    const avery = await withAccounts("Avery", "avery@example.com", context);
    const blake = await withAccounts("Blake", "blake@example.com", context);
    await snapshot(app, blake.cookie, blake.brokerage.id, "2026-10-01", 100_000);

    const { body } = await investmentsOf(app, avery.cookie, "?date=2026-10-18");

    expect(body).toMatchObject({
      totalCents: 0,
      types: [{ accounts: [{ id: avery.brokerage.id, balanceCents: null }] }, { accounts: [{}] }, { accounts: [{}] }],
    });
  });
});

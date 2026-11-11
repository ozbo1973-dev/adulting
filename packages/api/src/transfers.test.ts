import { schema } from "@adulting/database";
import { createTestDb } from "@adulting/database/testing";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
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

  return { db, app, signUp };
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
 * A user with two Collections: Personal (checking, savings, a credit card and a brokerage account) and
 * Rental (checking).
 */
async function withBudget(name: string, email: string, { app, signUp }: Awaited<ReturnType<typeof setup>>) {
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
    savings: await account("Savings", "savings"),
    card: await account("Citi Card", "credit_card"),
    brokerage: await account("Brokerage", "investment"),
    rentalChecking: await account("Rental Checking", "checking", rental.id),
  };
}

type TransferBody = {
  date: string;
  amountCents: number;
  description?: string;
  fromAccountId: string;
  toAccountId: string;
};

function transfer(app: App, cookie: string, body: TransferBody) {
  return send(app, "POST", "/api/v1/transfers", cookie, body);
}

async function list(app: App, cookie: string, query = "") {
  return (await send(app, "GET", `/api/v1/transfers${query}`, cookie)).json();
}

async function messageOf(res: Response) {
  const body = (await res.json()) as { message?: string; issues?: { message: string }[] };
  return body.message ?? body.issues?.map((issue) => issue.message);
}

describe("recording a Transfer", () => {
  it("moves money from a cash Account to any other Account", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, savings, card, brokerage } = await withBudget("Avery", "avery@example.com", context);

    const toSavings = await transfer(app, cookie, {
      date: "2026-10-02",
      amountCents: 50_000,
      description: "  Rainy day fund ",
      fromAccountId: checking.id,
      toAccountId: savings.id,
    });
    const toCard = await transfer(app, cookie, {
      date: "2026-10-03",
      amountCents: 20_000,
      fromAccountId: savings.id,
      toAccountId: card.id,
    });
    const toBrokerage = await transfer(app, cookie, {
      date: "2026-10-04",
      amountCents: 100_000,
      description: "Index fund",
      fromAccountId: checking.id,
      toAccountId: brokerage.id,
    });

    expect(toSavings.status).toBe(201);
    expect(await toSavings.json()).toEqual({
      id: expect.any(String),
      date: "2026-10-02",
      amountCents: 50_000,
      description: "Rainy day fund",
      fromAccountId: checking.id,
      toAccountId: savings.id,
    });
    expect(toCard.status).toBe(201);
    // A description is optional.
    expect(await toCard.json()).toMatchObject({ description: "" });
    expect(toBrokerage.status).toBe(201);
    expect(await list(app, cookie)).toMatchObject([
      { description: "Index fund" },
      { description: "" },
      { description: "Rainy day fund" },
    ]);
  });

  it("refuses money from an Account that isn't cash", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, card, brokerage } = await withBudget("Avery", "avery@example.com", context);

    const responses = await Promise.all(
      [card, brokerage].map((account) =>
        transfer(app, cookie, { date: "2026-10-02", amountCents: 50_000, fromAccountId: account.id, toAccountId: checking.id }),
      ),
    );

    for (const res of responses) {
      expect(res.status).toBe(400);
      expect(await messageOf(res)).toBe("Transfer from a cash account: checking, savings or cash.");
    }
    expect(await list(app, cookie)).toEqual([]);
  });

  it("refuses a Transfer to the Account it came from", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking } = await withBudget("Avery", "avery@example.com", context);

    const res = await transfer(app, cookie, {
      date: "2026-10-02",
      amountCents: 50_000,
      fromAccountId: checking.id,
      toAccountId: checking.id,
    });

    expect(res.status).toBe(400);
    expect(await messageOf(res)).toBe("Transfer to a different account than the one it came from.");
  });

  it("explains what's missing or wrong", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie } = await withBudget("Avery", "avery@example.com", context);

    const res = await send(app, "POST", "/api/v1/transfers", cookie, {
      date: "2026-10-32",
      amountCents: 0,
      description: "x".repeat(201),
    });

    expect(res.status).toBe(400);
    expect(await messageOf(res)).toEqual([
      "Enter a date",
      "Enter an amount more than zero",
      "Use at most 200 characters",
      "Choose the account it came from",
      "Choose the account it went to",
    ]);
  });
});

describe("changing a Transfer", () => {
  async function withTransfer() {
    const context = await setup();
    const budget = await withBudget("Avery", "avery@example.com", context);
    const { id } = await created(
      transfer(context.app, budget.cookie, {
        date: "2026-10-02",
        amountCents: 50_000,
        description: "Rainy day fund",
        fromAccountId: budget.checking.id,
        toAccountId: budget.savings.id,
      }),
    );
    return { app: context.app, id, ...budget };
  }

  it("edits only the fields sent, and keeps it from a cash Account to another Account", async () => {
    const { app, cookie, id, checking, savings, card, brokerage } = await withTransfer();

    const edited = await send(app, "PATCH", `/api/v1/transfers/${id}`, cookie, { amountCents: 60_000, toAccountId: brokerage.id });
    const fromCard = await send(app, "PATCH", `/api/v1/transfers/${id}`, cookie, { fromAccountId: card.id });
    const toItself = await send(app, "PATCH", `/api/v1/transfers/${id}`, cookie, { toAccountId: checking.id });
    const swapped = await send(app, "PATCH", `/api/v1/transfers/${id}`, cookie, {
      fromAccountId: savings.id,
      toAccountId: checking.id,
      description: "",
    });

    expect(edited.status).toBe(200);
    expect(await edited.json()).toEqual({
      id,
      date: "2026-10-02",
      amountCents: 60_000,
      description: "Rainy day fund",
      fromAccountId: checking.id,
      toAccountId: brokerage.id,
    });
    expect(fromCard.status).toBe(400);
    expect(toItself.status).toBe(400);
    expect(swapped.status).toBe(200);
    expect(await swapped.json()).toMatchObject({ fromAccountId: savings.id, toAccountId: checking.id, description: "" });
  });

  it("deletes it", async () => {
    const { app, cookie, id } = await withTransfer();

    const deleted = await send(app, "DELETE", `/api/v1/transfers/${id}`, cookie);
    const again = await send(app, "DELETE", `/api/v1/transfers/${id}`, cookie);

    expect(deleted.status).toBe(204);
    expect(again.status).toBe(404);
    expect(await list(app, cookie)).toEqual([]);
  });
});

describe("finding Transfers", () => {
  async function withHistory() {
    const context = await setup();
    const budget = await withBudget("Avery", "avery@example.com", context);
    const { app } = context;
    const { cookie, checking, savings, brokerage, rentalChecking } = budget;
    const add = (date: string, description: string, fromAccountId: string, toAccountId: string) =>
      transfer(app, cookie, { date, amountCents: 1_000, description, fromAccountId, toAccountId });
    await add("2026-09-30", "September savings", checking.id, savings.id);
    await add("2026-10-01", "October savings", checking.id, savings.id);
    await add("2026-10-02", "Repairs fund", checking.id, rentalChecking.id);
    await add("2026-10-03", "Index Fund", savings.id, brokerage.id);
    await add("2026-10-15", "Fund 100%", rentalChecking.id, savings.id);
    return { app, ...budget };
  }

  const descriptions = (transfers: unknown) => (transfers as { description: string }[]).map((t) => t.description);

  it("lists them newest first, and in the order they were added on the same day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const context = await setup();
      const { app } = context;
      const { cookie, checking, savings } = await withBudget("Avery", "avery@example.com", context);
      for (const description of ["First", "Second", "Third"]) {
        await transfer(app, cookie, {
          date: "2026-10-03",
          amountCents: 100,
          description,
          fromAccountId: checking.id,
          toAccountId: savings.id,
        });
      }

      expect(descriptions(await list(app, cookie))).toEqual(["Third", "Second", "First"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("filters by month, and by an Account or Collection at either end", async () => {
    const { app, cookie, brokerage, rentalChecking, rental } = await withHistory();

    expect(descriptions(await list(app, cookie, "?month=2026-10"))).toEqual([
      "Fund 100%",
      "Index Fund",
      "Repairs fund",
      "October savings",
    ]);
    expect(descriptions(await list(app, cookie, `?accountId=${brokerage.id}`))).toEqual(["Index Fund"]);
    expect(descriptions(await list(app, cookie, `?accountId=${rentalChecking.id}&month=2026-10`))).toEqual([
      "Fund 100%",
      "Repairs fund",
    ]);
    expect(descriptions(await list(app, cookie, `?collectionId=${rental.id}`))).toEqual(["Fund 100%", "Repairs fund"]);
  });

  it("searches descriptions, ignoring case and taking the search literally", async () => {
    const { app, cookie } = await withHistory();

    expect(descriptions(await list(app, cookie, "?q=fund"))).toEqual(["Fund 100%", "Index Fund", "Repairs fund"]);
    expect(descriptions(await list(app, cookie, "?q=100%25"))).toEqual(["Fund 100%"]);
    expect(descriptions(await list(app, cookie, "?q=_"))).toEqual([]);
  });

  it("refuses a filter that can't match anything", async () => {
    const { app, cookie } = await withHistory();

    const res = await send(app, "GET", "/api/v1/transfers?accountId=checking", cookie);

    expect(res.status).toBe(400);
  });
});

describe("Transfers and the Budget", () => {
  it("are never income or expense, and never change an Account's balance", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, savings } = await withBudget("Avery", "avery@example.com", context);
    const salary = await created(send(app, "POST", "/api/v1/categories", cookie, { name: "Salary", type: "income" }));
    await send(app, "POST", "/api/v1/budget-months", cookie, { month: "2026-10" });
    await send(app, "POST", "/api/v1/transactions", cookie, {
      date: "2026-10-01",
      amountCents: 520_000,
      description: "October pay",
      categoryId: salary.id,
      accountId: checking.id,
    });
    for (const account of [checking, savings]) {
      await send(app, "POST", "/api/v1/balance-snapshots", cookie, {
        accountId: account.id,
        date: "2026-10-01",
        amountCents: 100_000,
      });
    }
    const get = async (path: string) => (await send(app, "GET", path, cookie)).json();
    const budgetViews = () =>
      Promise.all([
        get("/api/v1/budget-months/2026-10"),
        get(`/api/v1/accounts/${checking.id}`),
        get(`/api/v1/accounts/${savings.id}`),
        get("/api/v1/transactions"),
      ]);
    const before = await budgetViews();

    const res = await transfer(app, cookie, {
      date: "2026-10-02",
      amountCents: 50_000,
      fromAccountId: checking.id,
      toAccountId: savings.id,
    });

    expect(res.status).toBe(201);
    expect(await budgetViews()).toEqual(before);
    expect(before[0]).toMatchObject({ actuals: [{ categoryId: salary.id, actualCents: 520_000 }] });
  });
});

describe("another user's Transfers", () => {
  async function averyAndBlake() {
    const context = await setup();
    const avery = await withBudget("Avery", "avery@example.com", context);
    const blake = await withBudget("Blake", "blake@example.com", context);
    const averys = await created(
      transfer(context.app, avery.cookie, {
        date: "2026-10-02",
        amountCents: 50_000,
        description: "Rainy day fund",
        fromAccountId: avery.checking.id,
        toAccountId: avery.savings.id,
      }),
    );
    return { db: context.db, app: context.app, avery, blake, averys };
  }

  it("can't be seen, changed or deleted", async () => {
    const { app, avery, blake, averys } = await averyAndBlake();
    const before = await list(app, avery.cookie);

    const listed = await list(app, blake.cookie);
    const edited = await send(app, "PATCH", `/api/v1/transfers/${averys.id}`, blake.cookie, { amountCents: 1 });
    const deleted = await send(app, "DELETE", `/api/v1/transfers/${averys.id}`, blake.cookie);

    expect(listed).toEqual([]);
    expect(edited.status).toBe(404);
    expect(deleted.status).toBe(404);
    expect(await list(app, avery.cookie)).toEqual(before);
  });

  it("can't use another user's Accounts at either end", async () => {
    const { app, avery, blake, averys } = await averyAndBlake();
    const mine = { date: "2026-10-02", amountCents: 100, fromAccountId: blake.checking.id, toAccountId: blake.savings.id };

    const responses = [
      await transfer(app, blake.cookie, { ...mine, fromAccountId: avery.checking.id }),
      await transfer(app, blake.cookie, { ...mine, toAccountId: avery.savings.id }),
      await send(app, "PATCH", `/api/v1/transfers/${averys.id}`, avery.cookie, { fromAccountId: blake.checking.id }),
      await send(app, "PATCH", `/api/v1/transfers/${averys.id}`, avery.cookie, { toAccountId: blake.savings.id }),
    ];

    expect(responses.map((res) => res.status)).toEqual([404, 404, 404, 404]);
    expect(await Promise.all(responses.map((res) => res.json()))).toEqual([
      { error: "account_not_found" },
      { error: "account_not_found" },
      { error: "account_not_found" },
      { error: "account_not_found" },
    ]);
    expect(await list(app, blake.cookie)).toEqual([]);
  });

  it("are only for signed-in users", async () => {
    const { app, avery, averys } = await averyAndBlake();

    const responses = [
      await send(app, "GET", "/api/v1/transfers", ""),
      await transfer(app, "", {
        date: "2026-10-02",
        amountCents: 100,
        fromAccountId: avery.checking.id,
        toAccountId: avery.savings.id,
      }),
      await send(app, "PATCH", `/api/v1/transfers/${averys.id}`, "", { amountCents: 1 }),
      await send(app, "DELETE", `/api/v1/transfers/${averys.id}`, ""),
    ];

    expect(responses.map((res) => res.status)).toEqual([401, 401, 401, 401]);
  });

  it("go when their Household is deleted", async () => {
    const { db, app, blake } = await averyAndBlake();
    await transfer(app, blake.cookie, {
      date: "2026-10-04",
      amountCents: 2_500,
      description: "Blake's savings",
      fromAccountId: blake.checking.id,
      toAccountId: blake.savings.id,
    });
    const [averys] = await db
      .select({ id: schema.householdMember.householdId })
      .from(schema.householdMember)
      .innerJoin(schema.user, eq(schema.user.id, schema.householdMember.userId))
      .where(eq(schema.user.email, "avery@example.com"));

    await db.delete(schema.household).where(eq(schema.household.id, averys!.id));

    expect(await db.select({ description: schema.transfer.description }).from(schema.transfer)).toEqual([
      { description: "Blake's savings" },
    ]);
  });
});

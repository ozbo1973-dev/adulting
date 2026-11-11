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
 * Rental (checking), and Salary, Rent, Groceries and Card payment Categories.
 */
async function withBudget(name: string, email: string, { app, signUp }: Awaited<ReturnType<typeof setup>>) {
  const cookie = await signUp(name, email);
  const personal = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Personal" }));
  const rental = await created(send(app, "POST", "/api/v1/collections", cookie, { name: "Rental" }));
  const account = (accountName: string, type: string, collectionId = personal.id) =>
    created(send(app, "POST", "/api/v1/accounts", cookie, { name: accountName, type, collectionId }));
  const category = (categoryName: string, type: "income" | "expense") =>
    created(send(app, "POST", "/api/v1/categories", cookie, { name: categoryName, type }));
  return {
    cookie,
    personal,
    rental,
    checking: await account("Checking", "checking"),
    savings: await account("Savings", "savings"),
    card: await account("Citi Card", "credit_card"),
    brokerage: await account("Brokerage", "investment"),
    rentalChecking: await account("Rental Checking", "checking", rental.id),
    salary: await category("Salary", "income"),
    rent: await category("Rent", "expense"),
    groceries: await category("Groceries", "expense"),
    cardPayment: await category("Card payment", "expense"),
  };
}

type TransactionBody = {
  date: string;
  amountCents: number;
  description: string;
  categoryId: string;
  accountId: string;
  liabilityAccountId?: string | null;
};

function record(app: App, cookie: string, body: TransactionBody) {
  return send(app, "POST", "/api/v1/transactions", cookie, body);
}

async function list(app: App, cookie: string, query = "") {
  return (await send(app, "GET", `/api/v1/transactions${query}`, cookie)).json();
}

async function messageOf(res: Response) {
  const body = (await res.json()) as { message?: string; issues?: { message: string }[] };
  return body.message ?? body.issues?.map((issue) => issue.message);
}

describe("recording a Transaction", () => {
  it("records income into, or an expense out of, a cash Account", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, savings, salary, groceries } = await withBudget("Avery", "avery@example.com", context);

    const income = await record(app, cookie, {
      date: "2026-10-01",
      amountCents: 520_000,
      description: "  October pay ",
      categoryId: salary.id,
      accountId: checking.id,
    });
    const expense = await record(app, cookie, {
      date: "2026-10-03",
      amountCents: 8_412,
      description: "Corner market",
      categoryId: groceries.id,
      accountId: savings.id,
    });

    expect(income.status).toBe(201);
    expect(await income.json()).toEqual({
      id: expect.any(String),
      date: "2026-10-01",
      amountCents: 520_000,
      description: "October pay",
      categoryId: salary.id,
      accountId: checking.id,
      liabilityAccountId: null,
    });
    expect(expense.status).toBe(201);
    expect(await list(app, cookie)).toMatchObject([{ description: "Corner market" }, { description: "October pay" }]);
  });

  it("refuses an Account that isn't cash", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, card, brokerage, groceries } = await withBudget("Avery", "avery@example.com", context);

    const responses = await Promise.all(
      [card, brokerage].map((account) =>
        record(app, cookie, {
          date: "2026-10-03",
          amountCents: 8_412,
          description: "Corner market",
          categoryId: groceries.id,
          accountId: account.id,
        }),
      ),
    );

    for (const res of responses) {
      expect(res.status).toBe(400);
      expect(await messageOf(res)).toBe("Record transactions in a cash account: checking, savings or cash.");
    }
    expect(await list(app, cookie)).toEqual([]);
  });

  it("links a card or loan payment to the liability Account it paid", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, savings, card, cardPayment, salary } = await withBudget("Avery", "avery@example.com", context);
    const payment = {
      date: "2026-10-12",
      amountCents: 60_000,
      description: "Citi autopay",
      categoryId: cardPayment.id,
      accountId: checking.id,
    };

    const linked = await record(app, cookie, { ...payment, liabilityAccountId: card.id });
    const toCash = await record(app, cookie, { ...payment, liabilityAccountId: savings.id });
    const asIncome = await record(app, cookie, { ...payment, categoryId: salary.id, liabilityAccountId: card.id });

    expect(linked.status).toBe(201);
    expect(await linked.json()).toMatchObject({ liabilityAccountId: card.id });
    expect(toCash.status).toBe(400);
    expect(await messageOf(toCash)).toBe("Link a payment to a credit card, loan, mortgage or other liability.");
    expect(asIncome.status).toBe(400);
    expect(await messageOf(asIncome)).toBe("Only an expense can pay a card or loan. Choose an expense category.");
  });

  it("explains what's missing or wrong", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, groceries } = await withBudget("Avery", "avery@example.com", context);

    const res = await send(app, "POST", "/api/v1/transactions", cookie, {
      date: "2026-10-32",
      amountCents: 0,
      description: " ",
      categoryId: groceries.id,
      accountId: checking.id,
    });

    expect(res.status).toBe(400);
    expect(await messageOf(res)).toEqual(["Enter a date", "Enter an amount more than zero", "Enter a description"]);
  });
});

describe("changing a Transaction", () => {
  it("edits only the fields sent, and keeps it in a cash Account", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, savings, card, salary, groceries, cardPayment } = await withBudget("Avery", "avery@example.com", context);
    const { id } = await created(
      record(app, cookie, {
        date: "2026-10-03",
        amountCents: 8_412,
        description: "Corner market",
        categoryId: groceries.id,
        accountId: checking.id,
      }),
    );

    const edited = await send(app, "PATCH", `/api/v1/transactions/${id}`, cookie, {
      amountCents: 9_000,
      accountId: savings.id,
    });
    const toCard = await send(app, "PATCH", `/api/v1/transactions/${id}`, cookie, { accountId: card.id });
    const payment = await send(app, "PATCH", `/api/v1/transactions/${id}`, cookie, {
      categoryId: cardPayment.id,
      liabilityAccountId: card.id,
    });
    // A linked payment stays an expense.
    const paymentAsIncome = await send(app, "PATCH", `/api/v1/transactions/${id}`, cookie, { categoryId: salary.id });
    const unlinked = await send(app, "PATCH", `/api/v1/transactions/${id}`, cookie, { liabilityAccountId: null });

    expect(edited.status).toBe(200);
    expect(await edited.json()).toEqual({
      id,
      date: "2026-10-03",
      amountCents: 9_000,
      description: "Corner market",
      categoryId: groceries.id,
      accountId: savings.id,
      liabilityAccountId: null,
    });
    expect(toCard.status).toBe(400);
    expect(payment.status).toBe(200);
    expect(paymentAsIncome.status).toBe(400);
    expect(await payment.json()).toMatchObject({ categoryId: cardPayment.id, liabilityAccountId: card.id });
    expect(await unlinked.json()).toMatchObject({ categoryId: cardPayment.id, liabilityAccountId: null });
  });

  it("deletes it", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, groceries } = await withBudget("Avery", "avery@example.com", context);
    const { id } = await created(
      record(app, cookie, {
        date: "2026-10-03",
        amountCents: 8_412,
        description: "Corner market",
        categoryId: groceries.id,
        accountId: checking.id,
      }),
    );

    const deleted = await send(app, "DELETE", `/api/v1/transactions/${id}`, cookie);
    const again = await send(app, "DELETE", `/api/v1/transactions/${id}`, cookie);

    expect(deleted.status).toBe(204);
    expect(again.status).toBe(404);
    expect(await list(app, cookie)).toEqual([]);
  });
});

describe("a Transaction in an archived Category", () => {
  async function withArchivedGroceries() {
    const context = await setup();
    const budget = await withBudget("Avery", "avery@example.com", context);
    const { cookie, checking, groceries } = budget;
    const kept = await created(
      record(context.app, cookie, {
        date: "2026-10-03",
        amountCents: 8_412,
        description: "Corner market",
        categoryId: groceries.id,
        accountId: checking.id,
      }),
    );
    await send(context.app, "PATCH", `/api/v1/categories/${groceries.id}`, cookie, { archived: true });
    return { ...context, ...budget, kept };
  }

  const archivedMessage = "This category is archived. Restore it before using it again.";

  it("can't be recorded", async () => {
    const { app, cookie, checking, groceries } = await withArchivedGroceries();

    const res = await record(app, cookie, {
      date: "2026-10-05",
      amountCents: 2_000,
      description: "Farmers market",
      categoryId: groceries.id,
      accountId: checking.id,
    });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "category_archived", message: archivedMessage });
  });

  it("can't be moved there from another Category", async () => {
    const { app, cookie, checking, rent, groceries } = await withArchivedGroceries();
    const { id } = await created(
      record(app, cookie, {
        date: "2026-10-01",
        amountCents: 180_000,
        description: "October rent",
        categoryId: rent.id,
        accountId: checking.id,
      }),
    );

    const res = await send(app, "PATCH", `/api/v1/transactions/${id}`, cookie, { categoryId: groceries.id });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "category_archived", message: archivedMessage });
  });

  it("already there can still be edited and deleted", async () => {
    const { app, cookie, savings, kept } = await withArchivedGroceries();

    const edited = await send(app, "PATCH", `/api/v1/transactions/${kept.id}`, cookie, {
      amountCents: 9_000,
      accountId: savings.id,
    });
    const deleted = await send(app, "DELETE", `/api/v1/transactions/${kept.id}`, cookie);

    expect(edited.status).toBe(200);
    expect(await edited.json()).toMatchObject({ amountCents: 9_000, accountId: savings.id });
    expect(deleted.status).toBe(204);
  });
});

describe("finding Transactions", () => {
  async function withHistory() {
    const context = await setup();
    const budget = await withBudget("Avery", "avery@example.com", context);
    const { app } = context;
    const { cookie, checking, savings, rentalChecking, salary, rent, groceries } = budget;
    const add = (date: string, description: string, categoryId: string, accountId: string) =>
      record(app, cookie, { date, amountCents: 1_000, description, categoryId, accountId });
    await add("2026-09-30", "September pay", salary.id, checking.id);
    await add("2026-10-01", "October pay", salary.id, checking.id);
    await add("2026-10-02", "Tenant rent", rent.id, rentalChecking.id);
    await add("2026-10-03", "Corner Market", groceries.id, savings.id);
    await add("2026-10-15", "Supermarket 100%", groceries.id, checking.id);
    return { app, ...budget };
  }

  const descriptions = (transactions: unknown) => (transactions as { description: string }[]).map((t) => t.description);

  it("lists them newest first, and in the order they were added on the same day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const context = await setup();
      const { app } = context;
      const { cookie, checking, groceries } = await withBudget("Avery", "avery@example.com", context);
      for (const description of ["First", "Second", "Third"]) {
        await record(app, cookie, { date: "2026-10-03", amountCents: 100, description, categoryId: groceries.id, accountId: checking.id });
      }

      expect(descriptions(await list(app, cookie))).toEqual(["Third", "Second", "First"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("filters by month, Category, Account and Collection", async () => {
    const { app, cookie, checking, rental, groceries } = await withHistory();

    expect(descriptions(await list(app, cookie, "?month=2026-10"))).toEqual([
      "Supermarket 100%",
      "Corner Market",
      "Tenant rent",
      "October pay",
    ]);
    expect(descriptions(await list(app, cookie, `?categoryId=${groceries.id}`))).toEqual(["Supermarket 100%", "Corner Market"]);
    expect(descriptions(await list(app, cookie, `?accountId=${checking.id}&month=2026-10`))).toEqual([
      "Supermarket 100%",
      "October pay",
    ]);
    expect(descriptions(await list(app, cookie, `?collectionId=${rental.id}`))).toEqual(["Tenant rent"]);
  });

  it("searches descriptions, ignoring case and taking the search literally", async () => {
    const { app, cookie } = await withHistory();

    expect(descriptions(await list(app, cookie, "?q=market"))).toEqual(["Supermarket 100%", "Corner Market"]);
    expect(descriptions(await list(app, cookie, "?q=100%25"))).toEqual(["Supermarket 100%"]);
    expect(descriptions(await list(app, cookie, "?q=%25"))).toEqual(["Supermarket 100%"]);
    expect(descriptions(await list(app, cookie, "?q=_"))).toEqual([]);
  });

  it("refuses a filter that can't match anything", async () => {
    const { app, cookie } = await withHistory();

    const res = await send(app, "GET", "/api/v1/transactions?month=october", cookie);

    expect(res.status).toBe(400);
  });
});

describe("another user's Transactions", () => {
  async function averyAndBlake() {
    const context = await setup();
    const avery = await withBudget("Avery", "avery@example.com", context);
    const blake = await withBudget("Blake", "blake@example.com", context);
    const transaction = await created(
      record(context.app, avery.cookie, {
        date: "2026-10-03",
        amountCents: 8_412,
        description: "Corner market",
        categoryId: avery.groceries.id,
        accountId: avery.checking.id,
      }),
    );
    return { db: context.db, app: context.app, avery, blake, transaction };
  }

  it("can't be seen, changed or deleted", async () => {
    const { app, avery, blake, transaction } = await averyAndBlake();
    const before = await list(app, avery.cookie);

    const listed = await list(app, blake.cookie);
    const edited = await send(app, "PATCH", `/api/v1/transactions/${transaction.id}`, blake.cookie, { amountCents: 1 });
    const deleted = await send(app, "DELETE", `/api/v1/transactions/${transaction.id}`, blake.cookie);

    expect(listed).toEqual([]);
    expect(edited.status).toBe(404);
    expect(deleted.status).toBe(404);
    expect(await list(app, avery.cookie)).toEqual(before);
  });

  it("can't use another user's Accounts or Categories", async () => {
    const { app, avery, blake, transaction } = await averyAndBlake();
    const mine = {
      date: "2026-10-03",
      amountCents: 100,
      description: "Mine",
      categoryId: blake.groceries.id,
      accountId: blake.checking.id,
    };

    const responses = [
      await record(app, blake.cookie, { ...mine, accountId: avery.checking.id }),
      await record(app, blake.cookie, { ...mine, categoryId: avery.groceries.id }),
      await record(app, blake.cookie, { ...mine, categoryId: blake.cardPayment.id, liabilityAccountId: avery.card.id }),
      await send(app, "PATCH", `/api/v1/transactions/${transaction.id}`, avery.cookie, { accountId: blake.checking.id }),
      await send(app, "PATCH", `/api/v1/transactions/${transaction.id}`, avery.cookie, { categoryId: blake.groceries.id }),
    ];

    expect(responses.map((res) => res.status)).toEqual([404, 404, 404, 404, 404]);
    expect(await Promise.all(responses.map((res) => res.json()))).toEqual([
      { error: "account_not_found" },
      { error: "category_not_found" },
      { error: "account_not_found" },
      { error: "account_not_found" },
      { error: "category_not_found" },
    ]);
    expect(await list(app, blake.cookie)).toEqual([]);
  });

  it("are only for signed-in users", async () => {
    const { app, avery, transaction } = await averyAndBlake();

    const responses = [
      await send(app, "GET", "/api/v1/transactions", ""),
      await record(app, "", {
        date: "2026-10-03",
        amountCents: 100,
        description: "Mine",
        categoryId: avery.groceries.id,
        accountId: avery.checking.id,
      }),
      await send(app, "PATCH", `/api/v1/transactions/${transaction.id}`, "", { amountCents: 1 }),
      await send(app, "DELETE", `/api/v1/transactions/${transaction.id}`, ""),
    ];

    expect(responses.map((res) => res.status)).toEqual([401, 401, 401, 401]);
  });

  it("go when their Household is deleted, payments to a card included", async () => {
    const { db, app, avery, blake } = await averyAndBlake();
    await record(app, avery.cookie, {
      date: "2026-10-05",
      amountCents: 40_000,
      description: "Citi autopay",
      categoryId: avery.cardPayment.id,
      accountId: avery.checking.id,
      liabilityAccountId: avery.card.id,
    });
    await record(app, blake.cookie, {
      date: "2026-10-04",
      amountCents: 2_500,
      description: "Blake's lunch",
      categoryId: blake.groceries.id,
      accountId: blake.checking.id,
    });
    const [averys] = await db
      .select({ id: schema.householdMember.householdId })
      .from(schema.householdMember)
      .innerJoin(schema.user, eq(schema.user.id, schema.householdMember.userId))
      .where(eq(schema.user.email, "avery@example.com"));

    await db.delete(schema.household).where(eq(schema.household.id, averys!.id));

    expect(await db.select({ description: schema.transaction.description }).from(schema.transaction)).toEqual([
      { description: "Blake's lunch" },
    ]);
  });
});

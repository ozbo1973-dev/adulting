import { createTestDb } from "@adulting/database/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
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

type App = Awaited<ReturnType<typeof setup>>["app"];

function send(app: App, method: string, path: string, cookie: string, body?: unknown) {
  return app.request(path, {
    method,
    headers: { "content-type": "application/json", origin, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function budgetOf(app: App, cookie: string) {
  return (await send(app, "GET", "/api/v1/budget", cookie)).json();
}

afterEach(() => {
  vi.useRealTimers();
});

describe("/api/v1/budget", () => {
  it("starts blank, with one Budget per user created on first use", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");

    const first = await send(app, "GET", "/api/v1/budget", avery);
    const again = await send(app, "GET", "/api/v1/budget", avery);

    expect(first.status).toBe(200);
    const budget = (await first.json()) as { id: string; collections: unknown[] };
    expect(budget).toEqual({ id: expect.any(String), collections: [] });
    expect(await again.json()).toEqual(budget);
  });
});

type Created = { id: string };

async function createCollection(app: App, cookie: string, name: string) {
  return (await (await send(app, "POST", "/api/v1/collections", cookie, { name })).json()) as Created;
}

async function createAccount(
  app: App,
  cookie: string,
  body: { name: string; type: string; collectionId: string; website?: string },
) {
  return (await (await send(app, "POST", "/api/v1/accounts", cookie, body)).json()) as Created;
}

describe("/api/v1/collections and /api/v1/accounts", () => {
  it("adds named Collections and typed Accounts to the user's Budget", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");

    const collectionRes = await send(app, "POST", "/api/v1/collections", avery, { name: " Personal " });
    expect(collectionRes.status).toBe(201);
    const personal = (await collectionRes.json()) as Created;
    expect(personal).toEqual({ id: expect.any(String), name: "Personal", accounts: [] });

    const accountRes = await send(app, "POST", "/api/v1/accounts", avery, {
      name: "Wells Fargo Joint",
      type: "checking",
      collectionId: personal.id,
    });
    expect(accountRes.status).toBe(201);
    const checking = (await accountRes.json()) as Created;
    expect(checking).toEqual({
      id: expect.any(String),
      name: "Wells Fargo Joint",
      type: "checking",
      collectionId: personal.id,
      website: null,
    });

    expect(await budgetOf(app, avery)).toEqual({
      id: expect.any(String),
      collections: [{ id: personal.id, name: "Personal", accounts: [checking] }],
    });
  });

  it("lists Collections and Accounts in the order they were added, even when added in the same instant", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    vi.useFakeTimers({ toFake: ["Date"] });

    const collectionNames = ["Personal", "Rental", "Cabin", "Boat"];
    const collections: Created[] = [];
    for (const name of collectionNames) {
      collections.push((await (await send(app, "POST", "/api/v1/collections", avery, { name })).json()) as Created);
    }
    const accountNames = ["Checking", "Savings", "Card", "Mortgage", "Home", "Brokerage"];
    for (const name of accountNames) {
      await send(app, "POST", "/api/v1/accounts", avery, { name, type: "checking", collectionId: collections[0]?.id });
    }

    const budget = (await budgetOf(app, avery)) as { collections: { name: string; accounts: { name: string }[] }[] };
    expect(budget.collections.map((collection) => collection.name)).toEqual(collectionNames);
    expect(budget.collections[0]?.accounts.map((account) => account.name)).toEqual(accountNames);
  });
});

describe("changing Collections", () => {
  it("renames a Collection", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const rental = await createCollection(app, avery, "Rental");

    const res = await send(app, "PATCH", `/api/v1/collections/${rental.id}`, avery, { name: "Rental property" });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: rental.id, name: "Rental property", accounts: [] });
    expect(await budgetOf(app, avery)).toMatchObject({ collections: [{ name: "Rental property" }] });
  });

  it("refuses to delete a Collection that still has Accounts, and deletes it once empty", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const personal = await createCollection(app, avery, "Personal");
    const card = await createAccount(app, avery, { name: "Citi Card", type: "credit_card", collectionId: personal.id });

    const refused = await send(app, "DELETE", `/api/v1/collections/${personal.id}`, avery);

    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: "collection_not_empty",
      message: "Move or delete this collection's 1 account before deleting it.",
    });
    expect(await budgetOf(app, avery)).toMatchObject({ collections: [{ id: personal.id, accounts: [{ id: card.id }] }] });

    expect((await send(app, "DELETE", `/api/v1/accounts/${card.id}`, avery)).status).toBe(204);
    expect((await send(app, "DELETE", `/api/v1/collections/${personal.id}`, avery)).status).toBe(204);
    expect(await budgetOf(app, avery)).toMatchObject({ collections: [] });
  });
});

describe("changing Accounts", () => {
  it("edits an Account's name and type and moves it to another Collection", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const personal = await createCollection(app, avery, "Personal");
    const rental = await createCollection(app, avery, "Rental property");
    const loan = await createAccount(app, avery, { name: "House loan", type: "loan", collectionId: personal.id });

    const edited = await send(app, "PATCH", `/api/v1/accounts/${loan.id}`, avery, { name: "Rental mortgage", type: "mortgage" });
    const moved = await send(app, "PATCH", `/api/v1/accounts/${loan.id}`, avery, { collectionId: rental.id });

    expect(edited.status).toBe(200);
    expect(await edited.json()).toEqual({ id: loan.id, name: "Rental mortgage", type: "mortgage", collectionId: personal.id, website: null });
    expect(moved.status).toBe(200);
    expect(await moved.json()).toEqual({ id: loan.id, name: "Rental mortgage", type: "mortgage", collectionId: rental.id, website: null });
    expect(await budgetOf(app, avery)).toMatchObject({
      collections: [
        { id: personal.id, accounts: [] },
        { id: rental.id, accounts: [{ id: loan.id }] },
      ],
    });
  });

  it("keeps an Account's Website, adding https:// to a bare domain, until it's cleared", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const personal = await createCollection(app, avery, "Personal");

    const given = await send(app, "POST", "/api/v1/accounts", avery, {
      name: "Wells Fargo Joint",
      type: "checking",
      collectionId: personal.id,
      website: "https://www.wellsfargo.com",
    });
    const bare = await createAccount(app, avery, {
      name: "Citi Card",
      type: "credit_card",
      collectionId: personal.id,
      website: "citi.com",
    });
    const renamed = await send(app, "PATCH", `/api/v1/accounts/${bare.id}`, avery, { name: "Joint Citi Card" });
    const changed = await send(app, "PATCH", `/api/v1/accounts/${bare.id}`, avery, { website: "online.citi.com" });
    const cleared = await send(app, "PATCH", `/api/v1/accounts/${bare.id}`, avery, { website: "" });

    expect(given.status).toBe(201);
    expect(await given.json()).toMatchObject({ website: "https://www.wellsfargo.com" });
    expect(bare).toMatchObject({ website: "https://citi.com" });
    expect(await renamed.json()).toMatchObject({ name: "Joint Citi Card", website: "https://citi.com" });
    expect(await changed.json()).toMatchObject({ website: "https://online.citi.com" });
    expect(await cleared.json()).toMatchObject({ name: "Joint Citi Card", website: null });
    expect(await budgetOf(app, avery)).toMatchObject({
      collections: [{ accounts: [{ website: "https://www.wellsfargo.com" }, { website: null }] }],
    });
    expect(await (await send(app, "GET", `/api/v1/accounts/${bare.id}`, avery)).json()).toMatchObject({ website: null });
  });

  it("clears an Account's Website with null", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const personal = await createCollection(app, avery, "Personal");
    const savings = await createAccount(app, avery, {
      name: "Savings",
      type: "savings",
      collectionId: personal.id,
      website: "bank.example.com",
    });

    const cleared = await send(app, "PATCH", `/api/v1/accounts/${savings.id}`, avery, { website: null });

    expect(await cleared.json()).toMatchObject({ website: null });
  });
});

describe("Accounts with Transactions", () => {
  /** A user with a checking Account and a credit card, a checking expense and a card payment from checking. */
  async function withTransactions() {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const personal = await createCollection(app, avery, "Personal");
    const checking = await createAccount(app, avery, { name: "Checking", type: "checking", collectionId: personal.id });
    const card = await createAccount(app, avery, { name: "Citi Card", type: "credit_card", collectionId: personal.id });
    const savings = await createAccount(app, avery, { name: "Savings", type: "savings", collectionId: personal.id });
    const groceries = (await (
      await send(app, "POST", "/api/v1/categories", avery, { name: "Groceries", type: "expense" })
    ).json()) as Created;
    const transaction = { date: "2026-10-03", description: "Corner market", categoryId: groceries.id, accountId: checking.id };
    await send(app, "POST", "/api/v1/transactions", avery, { ...transaction, amountCents: 8_412 });
    await send(app, "POST", "/api/v1/transactions", avery, { ...transaction, amountCents: 60_000, liabilityAccountId: card.id });
    return { app, avery, personal, checking, card, savings };
  }

  it("must stay cash, though they can change between checking, savings and cash", async () => {
    const { app, avery, personal, checking } = await withTransactions();

    const toSavings = await send(app, "PATCH", `/api/v1/accounts/${checking.id}`, avery, { type: "savings" });
    const toCard = await send(app, "PATCH", `/api/v1/accounts/${checking.id}`, avery, { type: "credit_card" });
    const toProperty = await send(app, "PATCH", `/api/v1/accounts/${checking.id}`, avery, { type: "property" });

    expect(toSavings.status).toBe(200);
    expect(await toSavings.json()).toEqual({ id: checking.id, name: "Checking", type: "savings", collectionId: personal.id, website: null });
    for (const res of [toCard, toProperty]) {
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({
        error: "account_must_stay_cash",
        message: "This account has transactions or transfers out, so it must stay a cash account.",
      });
    }
    expect(await budgetOf(app, avery)).toMatchObject({ collections: [{ accounts: [{ id: checking.id, type: "savings" }, {}, {}] }] });
  });

  it("must stay a liability while payments are linked to them", async () => {
    const { app, avery, card } = await withTransactions();

    const toLoan = await send(app, "PATCH", `/api/v1/accounts/${card.id}`, avery, { type: "loan" });
    const toChecking = await send(app, "PATCH", `/api/v1/accounts/${card.id}`, avery, { type: "checking" });

    expect(toLoan.status).toBe(200);
    expect(toChecking.status).toBe(409);
    expect(await toChecking.json()).toEqual({
      error: "account_must_stay_liability",
      message: "Payments are linked to this account, so it must stay a liability.",
    });
  });

  it("can change kind once they have none", async () => {
    const { app, avery, savings } = await withTransactions();

    const res = await send(app, "PATCH", `/api/v1/accounts/${savings.id}`, avery, { type: "investment" });

    expect(res.status).toBe(200);
  });

  it("can't be deleted until their Transactions are", async () => {
    const { app, avery, checking, card } = await withTransactions();

    const inAccount = await send(app, "DELETE", `/api/v1/accounts/${checking.id}`, avery);
    const paid = await send(app, "DELETE", `/api/v1/accounts/${card.id}`, avery);

    expect(inAccount.status).toBe(409);
    expect(await inAccount.json()).toEqual({
      error: "account_has_transactions",
      message: "Delete or move this account's 2 transactions before deleting it.",
    });
    expect(paid.status).toBe(409);
    expect(await paid.json()).toMatchObject({ message: "Delete or move this account's 1 transaction before deleting it." });
    const transactions = (await (await send(app, "GET", "/api/v1/transactions", avery)).json()) as Created[];
    for (const { id } of transactions) await send(app, "DELETE", `/api/v1/transactions/${id}`, avery);
    expect((await send(app, "DELETE", `/api/v1/accounts/${checking.id}`, avery)).status).toBe(204);
    expect((await send(app, "DELETE", `/api/v1/accounts/${card.id}`, avery)).status).toBe(204);
  });
});

describe("Accounts with Transfers", () => {
  /** A user with checking, savings and a brokerage Account, and Transfers from checking to the other two. */
  async function withTransfers() {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const personal = await createCollection(app, avery, "Personal");
    const checking = await createAccount(app, avery, { name: "Checking", type: "checking", collectionId: personal.id });
    const savings = await createAccount(app, avery, { name: "Savings", type: "savings", collectionId: personal.id });
    const brokerage = await createAccount(app, avery, { name: "Brokerage", type: "investment", collectionId: personal.id });
    const transfer = { date: "2026-10-02", amountCents: 50_000, fromAccountId: checking.id };
    await send(app, "POST", "/api/v1/transfers", avery, { ...transfer, toAccountId: savings.id });
    await send(app, "POST", "/api/v1/transfers", avery, { ...transfer, toAccountId: brokerage.id });
    return { app, avery, checking, savings, brokerage };
  }

  it("must stay cash while money is transferred out of them", async () => {
    const { app, avery, checking } = await withTransfers();

    const toSavings = await send(app, "PATCH", `/api/v1/accounts/${checking.id}`, avery, { type: "savings" });
    const toInvestment = await send(app, "PATCH", `/api/v1/accounts/${checking.id}`, avery, { type: "investment" });

    expect(toSavings.status).toBe(200);
    expect(toInvestment.status).toBe(409);
    expect(await toInvestment.json()).toEqual({
      error: "account_must_stay_cash",
      message: "This account has transactions or transfers out, so it must stay a cash account.",
    });
  });

  it("can change kind when money is only transferred into them", async () => {
    const { app, avery, savings } = await withTransfers();

    const res = await send(app, "PATCH", `/api/v1/accounts/${savings.id}`, avery, { type: "retirement" });

    expect(res.status).toBe(200);
  });

  it("can't be deleted until their Transfers, at either end, are", async () => {
    const { app, avery, checking, brokerage } = await withTransfers();

    const from = await send(app, "DELETE", `/api/v1/accounts/${checking.id}`, avery);
    const to = await send(app, "DELETE", `/api/v1/accounts/${brokerage.id}`, avery);

    expect(from.status).toBe(409);
    expect(await from.json()).toEqual({
      error: "account_has_transfers",
      message: "Delete or move this account's 2 transfers before deleting it.",
    });
    expect(to.status).toBe(409);
    expect(await to.json()).toMatchObject({ message: "Delete or move this account's 1 transfer before deleting it." });
    const transfers = (await (await send(app, "GET", "/api/v1/transfers", avery)).json()) as Created[];
    for (const { id } of transfers) await send(app, "DELETE", `/api/v1/transfers/${id}`, avery);
    expect((await send(app, "DELETE", `/api/v1/accounts/${checking.id}`, avery)).status).toBe(204);
    expect((await send(app, "DELETE", `/api/v1/accounts/${brokerage.id}`, avery)).status).toBe(204);
  });
});

describe("another user's Collections and Accounts", () => {
  async function averyAndBlake() {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const blake = await signUp("Blake", "blake@example.com");
    const personal = await createCollection(app, avery, "Personal");
    const savings = await createAccount(app, avery, { name: "Savings", type: "savings", collectionId: personal.id });
    const averysBudget = await budgetOf(app, avery);
    return { app, avery, blake, personal, savings, averysBudget };
  }

  it("can't be read", async () => {
    const { app, blake } = await averyAndBlake();

    expect(await budgetOf(app, blake)).toEqual({ id: expect.any(String), collections: [] });
  });

  it("can't be renamed, edited or deleted", async () => {
    const { app, avery, blake, personal, savings, averysBudget } = await averyAndBlake();

    const responses = [
      await send(app, "PATCH", `/api/v1/collections/${personal.id}`, blake, { name: "Mine now" }),
      await send(app, "DELETE", `/api/v1/collections/${personal.id}`, blake),
      await send(app, "PATCH", `/api/v1/accounts/${savings.id}`, blake, { name: "Mine now" }),
      await send(app, "DELETE", `/api/v1/accounts/${savings.id}`, blake),
    ];

    expect(responses.map((res) => res.status)).toEqual([404, 404, 404, 404]);
    expect(await budgetOf(app, avery)).toEqual(averysBudget);
  });

  it("can't have Accounts added to, or moved into, them", async () => {
    const { app, avery, blake, personal, averysBudget } = await averyAndBlake();
    const blakes = await createCollection(app, blake, "Blake's");
    const cash = await createAccount(app, blake, { name: "Wallet", type: "cash", collectionId: blakes.id });

    const added = await send(app, "POST", "/api/v1/accounts", blake, {
      name: "Sneaky",
      type: "cash",
      collectionId: personal.id,
    });
    const moved = await send(app, "PATCH", `/api/v1/accounts/${cash.id}`, blake, { collectionId: personal.id });

    expect(added.status).toBe(404);
    expect(await added.json()).toEqual({ error: "collection_not_found" });
    expect(moved.status).toBe(404);
    expect(await moved.json()).toEqual({ error: "collection_not_found" });
    expect(await budgetOf(app, avery)).toEqual(averysBudget);
    expect(await budgetOf(app, blake)).toMatchObject({ collections: [{ id: blakes.id, accounts: [{ id: cash.id }] }] });
  });

  it("are only for signed-in users", async () => {
    const { app, personal, savings } = await averyAndBlake();

    const responses = [
      await send(app, "GET", "/api/v1/budget", ""),
      await send(app, "POST", "/api/v1/collections", "", { name: "X" }),
      await send(app, "DELETE", `/api/v1/collections/${personal.id}`, ""),
      await send(app, "PATCH", `/api/v1/accounts/${savings.id}`, "", { name: "X" }),
    ];

    expect(responses.map((res) => res.status)).toEqual([401, 401, 401, 401]);
  });
});

describe("invalid input", () => {
  async function messagesFrom(res: Response) {
    const body = (await res.json()) as { issues: { message: string }[] };
    return body.issues.map((issue) => issue.message);
  }

  it("explains what's wrong with a Collection or an Account", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const personal = await createCollection(app, avery, "Personal");

    const blankCollection = await send(app, "POST", "/api/v1/collections", avery, { name: "  " });
    const longName = await send(app, "POST", "/api/v1/collections", avery, { name: "x".repeat(101) });
    const badAccount = await send(app, "POST", "/api/v1/accounts", avery, { name: "", type: "crypto", collectionId: "" });
    const blankRename = await send(app, "PATCH", `/api/v1/collections/${personal.id}`, avery, {});

    expect(blankCollection.status).toBe(400);
    expect(await messagesFrom(blankCollection)).toEqual(["Enter a collection name"]);
    expect(await messagesFrom(longName)).toEqual(["Use at most 100 characters"]);
    expect(badAccount.status).toBe(400);
    expect(await messagesFrom(badAccount)).toEqual(["Enter an account name", "Choose an account type", "Choose a collection"]);
    expect(await messagesFrom(blankRename)).toEqual(["Enter a collection name"]);
    expect(await budgetOf(app, avery)).toMatchObject({ collections: [{ name: "Personal", accounts: [] }] });
  });

  it("rejects a Website that isn't an http or https address", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const personal = await createCollection(app, avery, "Personal");
    const savings = await createAccount(app, avery, { name: "Savings", type: "savings", collectionId: personal.id });
    const account = { name: "Card", type: "credit_card", collectionId: personal.id };

    for (const website of ["javascript:alert(1)", "data:text/html,<b>hi</b>", "file:///etc/passwd", "mailto:x@y.z", "not a url"]) {
      const created = await send(app, "POST", "/api/v1/accounts", avery, { ...account, website });
      const updated = await send(app, "PATCH", `/api/v1/accounts/${savings.id}`, avery, { website });
      for (const res of [created, updated]) {
        expect(res.status).toBe(400);
        expect(await messagesFrom(res)).toEqual(["Enter a website address"]);
      }
    }
    expect(await budgetOf(app, avery)).toMatchObject({ collections: [{ accounts: [{ name: "Savings", website: null }] }] });
  });

  it("rejects fields that can't be set", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const personal = await createCollection(app, avery, "Personal");
    const savings = await createAccount(app, avery, { name: "Savings", type: "savings", collectionId: personal.id });

    expect((await send(app, "POST", "/api/v1/collections", avery, { name: "X", userId: "someone" })).status).toBe(400);
    expect((await send(app, "PATCH", `/api/v1/accounts/${savings.id}`, avery, { id: crypto.randomUUID() })).status).toBe(400);
  });

  it("treats an id that can't exist as not found", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");

    expect((await send(app, "PATCH", "/api/v1/collections/not-an-id", avery, { name: "X" })).status).toBe(404);
    expect((await send(app, "DELETE", "/api/v1/accounts/not-an-id", avery)).status).toBe(404);
  });
});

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

async function addCategory(app: App, cookie: string, name: string, type: "income" | "expense") {
  return (await (await send(app, "POST", "/api/v1/categories", cookie, { name, type })).json()) as Created;
}

async function categoriesOf(app: App, cookie: string, query = "") {
  return (await send(app, "GET", `/api/v1/categories${query}`, cookie)).json();
}

afterEach(() => {
  vi.useRealTimers();
});

describe("/api/v1/categories", () => {
  it("starts with no Categories", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");

    const res = await send(app, "GET", "/api/v1/categories", avery);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it("creates income and expense Categories, listed oldest first", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");

    const res = await send(app, "POST", "/api/v1/categories", avery, { name: "Salary", type: "income" });
    await addCategory(app, avery, "Groceries", "expense");

    expect(res.status).toBe(201);
    const salary = (await res.json()) as Created;
    expect(salary).toEqual({ id: expect.any(String), name: "Salary", type: "income", archived: false });
    expect(await categoriesOf(app, avery)).toEqual([
      { ...salary, plannedLater: [], deletable: true },
      { id: expect.any(String), name: "Groceries", type: "expense", archived: false, plannedLater: [], deletable: true },
    ]);
  });

  it("lists Categories in the order they were added, even when added in the same instant", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    vi.useFakeTimers({ toFake: ["Date"] });

    const names = ["Salary", "Rent", "Groceries", "Utilities", "Fuel", "Dining"];
    for (const name of names) await addCategory(app, avery, name, "expense");

    const categories = (await categoriesOf(app, avery)) as { name: string }[];
    expect(categories.map((category) => category.name)).toEqual(names);
  });

  it("renames and deletes a Category", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const food = await addCategory(app, avery, "Food", "expense");
    const rent = await addCategory(app, avery, "Rent", "expense");

    const renamed = await send(app, "PATCH", `/api/v1/categories/${food.id}`, avery, { name: "Groceries" });
    const deleted = await send(app, "DELETE", `/api/v1/categories/${rent.id}`, avery);

    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toEqual({ id: food.id, name: "Groceries", type: "expense", archived: false, plannedLater: [], deletable: true });
    expect(deleted.status).toBe(204);
    expect(await categoriesOf(app, avery)).toEqual([{ id: food.id, name: "Groceries", type: "expense", archived: false, plannedLater: [], deletable: true }]);
  });
});

describe("a Category with Transactions", () => {
  it("can't be deleted until its Transactions are", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const groceries = await addCategory(app, avery, "Groceries", "expense");
    const personal = (await (await send(app, "POST", "/api/v1/collections", avery, { name: "Personal" })).json()) as Created;
    const checking = (await (
      await send(app, "POST", "/api/v1/accounts", avery, { name: "Checking", type: "checking", collectionId: personal.id })
    ).json()) as Created;
    const transaction = (await (
      await send(app, "POST", "/api/v1/transactions", avery, {
        date: "2026-10-03",
        amountCents: 8_412,
        description: "Corner market",
        categoryId: groceries.id,
        accountId: checking.id,
      })
    ).json()) as Created;

    const refused = await send(app, "DELETE", `/api/v1/categories/${groceries.id}`, avery);
    await send(app, "DELETE", `/api/v1/transactions/${transaction.id}`, avery);
    const deleted = await send(app, "DELETE", `/api/v1/categories/${groceries.id}`, avery);

    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: "category_in_use",
      message: "This category has 1 transaction, so it can't be deleted. Archive it instead.",
    });
    expect(deleted.status).toBe(204);
  });
});

describe("another user's Categories", () => {
  async function averyAndBlake() {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const blake = await signUp("Blake", "blake@example.com");
    const salary = await addCategory(app, avery, "Salary", "income");
    return { app, avery, blake, salary };
  }

  it("can't be listed, renamed or deleted", async () => {
    const { app, avery, blake, salary } = await averyAndBlake();

    const responses = [
      await send(app, "PATCH", `/api/v1/categories/${salary.id}`, blake, { name: "Mine now" }),
      await send(app, "DELETE", `/api/v1/categories/${salary.id}`, blake),
    ];

    expect(await categoriesOf(app, blake)).toEqual([]);
    expect(responses.map((res) => res.status)).toEqual([404, 404]);
    expect(await categoriesOf(app, avery)).toEqual([{ id: salary.id, name: "Salary", type: "income", archived: false, plannedLater: [], deletable: true }]);
  });

  it("are only for signed-in users", async () => {
    const { app, salary } = await averyAndBlake();

    const responses = [
      await send(app, "GET", "/api/v1/categories", ""),
      await send(app, "POST", "/api/v1/categories", "", { name: "Salary", type: "income" }),
      await send(app, "PATCH", `/api/v1/categories/${salary.id}`, "", { name: "Pay" }),
      await send(app, "DELETE", `/api/v1/categories/${salary.id}`, ""),
    ];

    expect(responses.map((res) => res.status)).toEqual([401, 401, 401, 401]);
  });
});

describe("invalid Categories", () => {
  async function messagesFrom(res: Response) {
    const body = (await res.json()) as { issues: { message: string }[] };
    return body.issues.map((issue) => issue.message);
  }

  it("explains what's wrong", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const salary = await addCategory(app, avery, "Salary", "income");

    const blank = await send(app, "POST", "/api/v1/categories", avery, { name: " ", type: "savings" });
    const retyped = await send(app, "PATCH", `/api/v1/categories/${salary.id}`, avery, { type: "expense" });

    expect(blank.status).toBe(400);
    expect(await messagesFrom(blank)).toEqual(["Enter a category name", "Choose income or expense"]);
    // A Category's type can't change.
    expect(retyped.status).toBe(400);
    expect(await categoriesOf(app, avery)).toEqual([{ id: salary.id, name: "Salary", type: "income", archived: false, plannedLater: [], deletable: true }]);
    expect((await send(app, "DELETE", "/api/v1/categories/not-an-id", avery)).status).toBe(404);
  });
});

describe("archiving a Category", () => {
  it("moves it to the archived list, and restoring brings it back", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const salary = await addCategory(app, avery, "Salary", "income");
    const gifts = await addCategory(app, avery, "Gifts", "expense");

    const archived = await send(app, "PATCH", `/api/v1/categories/${gifts.id}`, avery, { archived: true });

    expect(archived.status).toBe(200);
    expect(await archived.json()).toEqual({ id: gifts.id, name: "Gifts", type: "expense", archived: true, plannedLater: [], deletable: true });
    expect(await categoriesOf(app, avery, "?archived=false")).toEqual([
      { id: salary.id, name: "Salary", type: "income", archived: false, plannedLater: [], deletable: true },
    ]);
    expect(await categoriesOf(app, avery, "?archived=true")).toEqual([
      { id: gifts.id, name: "Gifts", type: "expense", archived: true, plannedLater: [], deletable: true },
    ]);
    // Without a filter, every Category, archived or not.
    expect(((await categoriesOf(app, avery)) as { name: string }[]).map((category) => category.name)).toEqual([
      "Salary",
      "Gifts",
    ]);

    const restored = await send(app, "PATCH", `/api/v1/categories/${gifts.id}`, avery, { archived: false });

    expect(await restored.json()).toMatchObject({ archived: false });
    expect(await categoriesOf(app, avery, "?archived=true")).toEqual([]);
  });

  it("can still be renamed", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const gifts = await addCategory(app, avery, "Gifts", "expense");
    await send(app, "PATCH", `/api/v1/categories/${gifts.id}`, avery, { archived: true });

    const renamed = await send(app, "PATCH", `/api/v1/categories/${gifts.id}`, avery, { name: "Presents" });

    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toMatchObject({ name: "Presents", archived: true });
  });

  it("names the Budget Months after the current one that still plan it", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const gifts = await addCategory(app, avery, "Gifts", "expense");
    for (const month of ["2026-08", "2026-09", "2026-10", "2026-11"]) {
      await send(app, "POST", "/api/v1/budget-months", avery, { month });
    }
    await send(app, "DELETE", `/api/v1/budget-months/2026-10/categories/${gifts.id}`, avery);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-15T12:00:00Z"));

    const archived = await send(app, "PATCH", `/api/v1/categories/${gifts.id}`, avery, { archived: true });

    // September is the current month; October no longer plans it.
    expect(await archived.json()).toMatchObject({ plannedLater: ["2026-11"] });
    expect(await categoriesOf(app, avery)).toMatchObject([{ plannedLater: ["2026-11"] }]);
  });

  it("can't be done to another user's Category, nor with anything but true or false", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const blake = await signUp("Blake", "blake@example.com");
    const gifts = await addCategory(app, avery, "Gifts", "expense");

    const theirs = await send(app, "PATCH", `/api/v1/categories/${gifts.id}`, blake, { archived: true });
    const malformed = await send(app, "PATCH", `/api/v1/categories/${gifts.id}`, avery, { archived: "yes" });
    const badFilter = await send(app, "GET", "/api/v1/categories?archived=maybe", avery);

    expect([theirs.status, malformed.status, badFilter.status]).toEqual([404, 400, 400]);
    expect(await categoriesOf(app, avery)).toMatchObject([{ archived: false }]);
  });
});

describe("deleting a Category", () => {
  function plan(app: App, cookie: string, month: string, categoryId: string, plannedCents: number) {
    return send(app, "PUT", `/api/v1/budget-months/${month}/categories/${categoryId}`, cookie, { plannedCents });
  }

  async function plannedIn(app: App, cookie: string, month: string) {
    const budgetMonth = (await (await send(app, "GET", `/api/v1/budget-months/${month}`, cookie)).json()) as {
      categories: { name: string; plannedCents: number }[];
    };
    return budgetMonth.categories.map(({ name, plannedCents }) => ({ name, plannedCents }));
  }

  it("is refused once it has a planned amount in any Budget Month, and nothing changes", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const gifts = await addCategory(app, avery, "Gifts", "expense");
    for (const month of ["2026-08", "2026-09", "2026-10"]) await send(app, "POST", "/api/v1/budget-months", avery, { month });
    await plan(app, avery, "2026-08", gifts.id, 5_000);

    const refused = await send(app, "DELETE", `/api/v1/categories/${gifts.id}`, avery);

    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: "category_in_use",
      message: "This category is planned in 1 budget month, so it can't be deleted. Archive it instead.",
    });
    expect(await plannedIn(app, avery, "2026-08")).toEqual([{ name: "Gifts", plannedCents: 5_000 }]);
    expect(await plannedIn(app, avery, "2026-10")).toEqual([{ name: "Gifts", plannedCents: 0 }]);
  });

  it("succeeds when every Budget Month plans it at $0, taking those plan lines with it", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const salary = await addCategory(app, avery, "Salary", "income");
    const gifts = await addCategory(app, avery, "Gifts", "expense");
    for (const month of ["2026-08", "2026-09"]) await send(app, "POST", "/api/v1/budget-months", avery, { month });
    await plan(app, avery, "2026-08", gifts.id, 5_000);
    await plan(app, avery, "2026-08", gifts.id, 0);

    const deleted = await send(app, "DELETE", `/api/v1/categories/${gifts.id}`, avery);

    expect(deleted.status).toBe(204);
    expect(await plannedIn(app, avery, "2026-08")).toEqual([{ name: "Salary", plannedCents: 0 }]);
    expect(await plannedIn(app, avery, "2026-09")).toEqual([{ name: "Salary", plannedCents: 0 }]);
    expect(await categoriesOf(app, avery)).toMatchObject([{ id: salary.id }]);
  });

  it("is refused for an archived Category too, naming both its Transactions and its planned amounts", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const gifts = await addCategory(app, avery, "Gifts", "expense");
    for (const month of ["2026-08", "2026-09"]) await send(app, "POST", "/api/v1/budget-months", avery, { month });
    await plan(app, avery, "2026-08", gifts.id, 5_000);
    await plan(app, avery, "2026-09", gifts.id, 7_500);
    const personal = (await (await send(app, "POST", "/api/v1/collections", avery, { name: "Personal" })).json()) as Created;
    const checking = (await (
      await send(app, "POST", "/api/v1/accounts", avery, { name: "Checking", type: "checking", collectionId: personal.id })
    ).json()) as Created;
    for (const date of ["2026-08-03", "2026-09-03"]) {
      await send(app, "POST", "/api/v1/transactions", avery, {
        date,
        amountCents: 4_000,
        description: "Birthday present",
        categoryId: gifts.id,
        accountId: checking.id,
      });
    }
    await send(app, "PATCH", `/api/v1/categories/${gifts.id}`, avery, { archived: true });

    const refused = await send(app, "DELETE", `/api/v1/categories/${gifts.id}`, avery);

    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: "category_in_use",
      message: "This category has 2 transactions and is planned in 2 budget months, so it can't be deleted. Archive it instead.",
    });
    expect(await categoriesOf(app, avery)).toMatchObject([{ id: gifts.id, archived: true }]);
  });

  it("is allowed, the list says, only for Categories with no Transactions and nothing planned", async () => {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const salary = await addCategory(app, avery, "Salary", "income");
    const gifts = await addCategory(app, avery, "Gifts", "expense");
    const fuel = await addCategory(app, avery, "Fuel", "expense");
    await send(app, "POST", "/api/v1/budget-months", avery, { month: "2026-08" });
    await plan(app, avery, "2026-08", gifts.id, 5_000);
    const personal = (await (await send(app, "POST", "/api/v1/collections", avery, { name: "Personal" })).json()) as Created;
    const checking = (await (
      await send(app, "POST", "/api/v1/accounts", avery, { name: "Checking", type: "checking", collectionId: personal.id })
    ).json()) as Created;
    await send(app, "POST", "/api/v1/transactions", avery, {
      date: "2026-08-12",
      amountCents: 6_000,
      description: "Gas station",
      categoryId: fuel.id,
      accountId: checking.id,
    });
    await send(app, "PATCH", `/api/v1/categories/${gifts.id}`, avery, { archived: true });

    const listed = (await categoriesOf(app, avery)) as { id: string; deletable: boolean }[];

    expect(listed.map(({ id, deletable }) => ({ id, deletable }))).toEqual([
      { id: salary.id, deletable: true },
      { id: gifts.id, deletable: false },
      { id: fuel.id, deletable: false },
    ]);
  });
});

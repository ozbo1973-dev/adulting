import { describe, expect, it } from "vitest";
import { origin, testApp } from "./test-helpers";

async function setup() {
  const base = await testApp();
  const { app } = base;

  /** Signs up and verifies a user, returning their session cookie. */
  async function signUp(name: string, email: string) {
    return (await base.signUp(name, email)).cookie;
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

function startMonth(app: App, cookie: string, month: string) {
  return send(app, "POST", "/api/v1/budget-months", cookie, { month });
}

function plan(app: App, cookie: string, month: string, categoryId: string, plannedCents: number) {
  return send(app, "PUT", `/api/v1/budget-months/${month}/categories/${categoryId}`, cookie, { plannedCents });
}

async function monthOf(app: App, cookie: string, month: string) {
  return (await send(app, "GET", `/api/v1/budget-months/${month}`, cookie)).json();
}

/** A user with a salary and two expense Categories. */
async function withCategories(name: string, email: string, { app, signUp }: Awaited<ReturnType<typeof setup>>) {
  const cookie = await signUp(name, email);
  return {
    cookie,
    salary: await addCategory(app, cookie, "Salary", "income"),
    rent: await addCategory(app, cookie, "Rent", "expense"),
    groceries: await addCategory(app, cookie, "Groceries", "expense"),
  };
}

describe("the first Budget Month", () => {
  it("plans for every Category, starting at zero, until amounts are set", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, salary, rent, groceries } = await withCategories("Avery", "avery@example.com", context);

    const res = await startMonth(app, cookie, "2026-08");
    const planned = await plan(app, cookie, "2026-08", salary.id, 500_000);
    await plan(app, cookie, "2026-08", rent.id, 180_000);

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      id: expect.any(String),
      month: "2026-08",
      categories: [
        { id: salary.id, name: "Salary", type: "income", archived: false, plannedCents: 0 },
        { id: rent.id, name: "Rent", type: "expense", archived: false, plannedCents: 0 },
        { id: groceries.id, name: "Groceries", type: "expense", archived: false, plannedCents: 0 },
      ],
      actuals: [],
      transactionCount: 0,
    });
    expect(planned.status).toBe(200);
    expect(await planned.json()).toEqual({
      id: salary.id,
      name: "Salary",
      type: "income",
      archived: false,
      plannedCents: 500_000,
    });
    expect(await monthOf(app, cookie, "2026-08")).toMatchObject({
      categories: [{ plannedCents: 500_000 }, { plannedCents: 180_000 }, { plannedCents: 0 }],
    });
  });
});

describe("a new Budget Month", () => {
  it("starts as a copy of the latest month's Categories and planned amounts", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, salary, rent, groceries } = await withCategories("Avery", "avery@example.com", context);
    await startMonth(app, cookie, "2026-08");
    await plan(app, cookie, "2026-08", salary.id, 500_000);
    await startMonth(app, cookie, "2026-09");
    await plan(app, cookie, "2026-09", rent.id, 185_000);
    await send(app, "DELETE", `/api/v1/budget-months/2026-09/categories/${groceries.id}`, cookie);

    const res = await startMonth(app, cookie, "2026-10");

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      id: expect.any(String),
      month: "2026-10",
      categories: [
        { id: salary.id, name: "Salary", type: "income", archived: false, plannedCents: 500_000 },
        { id: rent.id, name: "Rent", type: "expense", archived: false, plannedCents: 185_000 },
      ],
      actuals: [],
      transactionCount: 0,
    });
  });

  it("can't be started twice", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, salary } = await withCategories("Avery", "avery@example.com", context);
    await startMonth(app, cookie, "2026-08");
    await plan(app, cookie, "2026-08", salary.id, 500_000);
    const august = await monthOf(app, cookie, "2026-08");

    const again = await startMonth(app, cookie, "2026-08");

    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({
      error: "month_taken",
      message: "That month's budget has already been started.",
    });
    expect(await monthOf(app, cookie, "2026-08")).toEqual(august);
  });
});

describe("editing a Budget Month", () => {
  it("changes only that month", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, salary, rent, groceries } = await withCategories("Avery", "avery@example.com", context);
    const bonus = await addCategory(app, cookie, "Bonus", "income");
    await send(app, "DELETE", `/api/v1/categories/${bonus.id}`, cookie);
    await startMonth(app, cookie, "2026-08");
    await plan(app, cookie, "2026-08", rent.id, 180_000);
    await startMonth(app, cookie, "2026-09");
    await startMonth(app, cookie, "2026-10");
    const september = await monthOf(app, cookie, "2026-09");
    const october = await monthOf(app, cookie, "2026-10");
    const gifts = await addCategory(app, cookie, "Gifts", "expense");

    // A past month: a new amount, a Category taken out and one added.
    await plan(app, cookie, "2026-08", rent.id, 175_000);
    const removed = await send(app, "DELETE", `/api/v1/budget-months/2026-08/categories/${groceries.id}`, cookie);
    const added = await plan(app, cookie, "2026-08", gifts.id, 5_000);

    expect(removed.status).toBe(204);
    expect(added.status).toBe(200);
    expect(await monthOf(app, cookie, "2026-08")).toEqual({
      id: expect.any(String),
      month: "2026-08",
      categories: [
        { id: salary.id, name: "Salary", type: "income", archived: false, plannedCents: 0 },
        { id: rent.id, name: "Rent", type: "expense", archived: false, plannedCents: 175_000 },
        { id: gifts.id, name: "Gifts", type: "expense", archived: false, plannedCents: 5_000 },
      ],
      actuals: [],
      transactionCount: 0,
    });
    expect(await monthOf(app, cookie, "2026-09")).toEqual(september);
    expect(await monthOf(app, cookie, "2026-10")).toEqual(october);
  });

  it("leaves the month it was copied from as it was", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, rent } = await withCategories("Avery", "avery@example.com", context);
    await startMonth(app, cookie, "2026-08");
    await plan(app, cookie, "2026-08", rent.id, 180_000);
    const august = await monthOf(app, cookie, "2026-08");

    await startMonth(app, cookie, "2026-09");
    await plan(app, cookie, "2026-09", rent.id, 190_000);

    expect(await monthOf(app, cookie, "2026-08")).toEqual(august);
  });

  it("refuses a negative planned amount", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, rent } = await withCategories("Avery", "avery@example.com", context);
    await startMonth(app, cookie, "2026-08");

    const res = await plan(app, cookie, "2026-08", rent.id, -1);

    expect(res.status).toBe(400);
    const body = (await res.json()) as { issues: { message: string }[] };
    expect(body.issues.map((issue) => issue.message)).toEqual(["Enter a planned amount of zero or more"]);
  });

  it("isn't possible for a month that hasn't been started", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, rent } = await withCategories("Avery", "avery@example.com", context);

    const res = await plan(app, cookie, "2026-08", rent.id, 1_000);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });
});

describe("a Budget Month's actuals", () => {
  it("add up each Category's Transactions dated in that month", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, salary, rent, groceries } = await withCategories("Avery", "avery@example.com", context);
    const gifts = await addCategory(app, cookie, "Gifts", "expense");
    const personal = (await (
      await send(app, "POST", "/api/v1/collections", cookie, { name: "Personal" })
    ).json()) as Created;
    const checking = (await (
      await send(app, "POST", "/api/v1/accounts", cookie, {
        name: "Checking",
        type: "checking",
        collectionId: personal.id,
      })
    ).json()) as Created;
    const spend = (date: string, amountCents: number, categoryId: string) =>
      send(app, "POST", "/api/v1/transactions", cookie, {
        date,
        amountCents,
        description: "x",
        categoryId,
        accountId: checking.id,
      });
    await startMonth(app, cookie, "2026-10");
    await spend("2026-09-30", 99_999, groceries.id);
    await spend("2026-10-01", 520_000, salary.id);
    await spend("2026-10-01", 180_000, rent.id);
    await spend("2026-10-04", 8_412, groceries.id);
    await spend("2026-10-31", 12_000, groceries.id);
    // Not in October's plan, but still spent.
    await spend("2026-10-20", 4_500, gifts.id);
    await spend("2026-11-01", 99_999, groceries.id);

    const october = (await monthOf(app, cookie, "2026-10")) as {
      actuals: { categoryId: string; actualCents: number }[];
    };

    expect(new Set(october.actuals)).toEqual(
      new Set([
        { categoryId: salary.id, actualCents: 520_000 },
        { categoryId: rent.id, actualCents: 180_000 },
        { categoryId: groceries.id, actualCents: 20_412 },
        { categoryId: gifts.id, actualCents: 4_500 },
      ]),
    );
  });

  it("are nothing until Transactions are recorded", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie } = await withCategories("Avery", "avery@example.com", context);

    const res = await startMonth(app, cookie, "2026-10");

    expect(await res.json()).toMatchObject({ actuals: [] });
    expect(await monthOf(app, cookie, "2026-10")).toMatchObject({ actuals: [] });
  });
});

describe("a Category changed at budget level", () => {
  it("is renamed in, and deleted from, every month", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, salary, rent, groceries } = await withCategories("Avery", "avery@example.com", context);
    await startMonth(app, cookie, "2026-08");
    await startMonth(app, cookie, "2026-09");

    await send(app, "PATCH", `/api/v1/categories/${rent.id}`, cookie, { name: "Housing" });
    await send(app, "DELETE", `/api/v1/categories/${groceries.id}`, cookie);

    for (const month of ["2026-08", "2026-09"]) {
      expect(await monthOf(app, cookie, month)).toMatchObject({
        categories: [
          { id: salary.id, name: "Salary" },
          { id: rent.id, name: "Housing" },
        ],
      });
    }
  });
});

describe("browsing Budget Months", () => {
  it("lists every month, oldest first, and shows any of them", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, salary } = await withCategories("Avery", "avery@example.com", context);
    await startMonth(app, cookie, "2026-09");
    await plan(app, cookie, "2026-09", salary.id, 510_000);
    await startMonth(app, cookie, "2026-10");
    // An earlier month can still be started; it copies the latest.
    await startMonth(app, cookie, "2025-12");

    const list = await send(app, "GET", "/api/v1/budget-months", cookie);
    const past = await send(app, "GET", "/api/v1/budget-months/2025-12", cookie);
    const missing = await send(app, "GET", "/api/v1/budget-months/2026-11", cookie);

    expect(list.status).toBe(200);
    expect(await list.json()).toEqual([
      { id: expect.any(String), month: "2025-12" },
      { id: expect.any(String), month: "2026-09" },
      { id: expect.any(String), month: "2026-10" },
    ]);
    expect(past.status).toBe(200);
    expect(await past.json()).toMatchObject({
      month: "2025-12",
      categories: [{ id: salary.id, plannedCents: 510_000 }, {}, {}],
    });
    expect(missing.status).toBe(404);
  });
});

describe("another user's Budget Months", () => {
  async function averyAndBlake() {
    const context = await setup();
    const avery = await withCategories("Avery", "avery@example.com", context);
    const blake = await withCategories("Blake", "blake@example.com", context);
    await startMonth(context.app, avery.cookie, "2026-10");
    await plan(context.app, avery.cookie, "2026-10", avery.rent.id, 180_000);
    const averysMonth = await monthOf(context.app, avery.cookie, "2026-10");
    return { app: context.app, avery, blake, averysMonth };
  }

  it("can't be seen", async () => {
    const { app, avery, blake } = await averyAndBlake();

    const shown = await send(app, "GET", "/api/v1/budget-months/2026-10", blake.cookie);
    const listed = await send(app, "GET", "/api/v1/budget-months", blake.cookie);

    expect(shown.status).toBe(404);
    expect(await listed.json()).toEqual([]);
    // Blake starting the same month gets their own copy, with their own Categories.
    const blakes = await startMonth(app, blake.cookie, "2026-10");
    expect(blakes.status).toBe(201);
    expect(await blakes.json()).toMatchObject({
      categories: [{ id: blake.salary.id }, { id: blake.rent.id }, { id: blake.groceries.id }],
    });
    expect(avery.rent.id).not.toBe(blake.rent.id);
  });

  it("can't be changed, nor take another user's Categories", async () => {
    const { app, avery, blake, averysMonth } = await averyAndBlake();
    await startMonth(app, blake.cookie, "2026-10");

    const responses = [
      // Avery's Category in Blake's month.
      await plan(app, blake.cookie, "2026-10", avery.rent.id, 1),
      await send(app, "DELETE", `/api/v1/budget-months/2026-10/categories/${avery.rent.id}`, blake.cookie),
      // Blake's Category in Avery's month, through Avery's session.
      await plan(app, avery.cookie, "2026-10", blake.rent.id, 1),
    ];

    expect(responses.map((res) => res.status)).toEqual([404, 404, 404]);
    expect(await responses[0]!.json()).toEqual({ error: "category_not_found" });
    expect(await monthOf(app, avery.cookie, "2026-10")).toEqual(averysMonth);
  });

  it("are only for signed-in users", async () => {
    const { app, avery } = await averyAndBlake();

    const responses = [
      await send(app, "GET", "/api/v1/budget-months", ""),
      await send(app, "GET", "/api/v1/budget-months/2026-10", ""),
      await startMonth(app, "", "2026-11"),
      await plan(app, "", "2026-10", avery.rent.id, 1),
      await send(app, "DELETE", `/api/v1/budget-months/2026-10/categories/${avery.rent.id}`, ""),
    ];

    expect(responses.map((res) => res.status)).toEqual([401, 401, 401, 401, 401]);
  });
});

describe("invalid months", () => {
  it("explains what's wrong, and treats a month that can't exist as not found", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, rent } = await withCategories("Avery", "avery@example.com", context);

    const blank = await startMonth(app, cookie, "2026-13");

    expect(blank.status).toBe(400);
    const body = (await blank.json()) as { issues: { message: string }[] };
    expect(body.issues.map((issue) => issue.message)).toEqual(["Choose a month"]);
    expect((await send(app, "GET", "/api/v1/budget-months/october", cookie)).status).toBe(404);
    expect((await plan(app, cookie, "2026-10", "not-an-id", 1)).status).toBe(404);
    expect((await plan(app, cookie, "2026-1", rent.id, 1)).status).toBe(404);
  });
});

describe("an archived Category", () => {
  function archive(app: App, cookie: string, categoryId: string, archived = true) {
    return send(app, "PATCH", `/api/v1/categories/${categoryId}`, cookie, { archived });
  }

  it("leaves every Budget Month's plan as it was, archived and restored", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, rent, groceries } = await withCategories("Avery", "avery@example.com", context);
    await startMonth(app, cookie, "2026-08");
    await plan(app, cookie, "2026-08", groceries.id, 60_000);
    await startMonth(app, cookie, "2026-09");
    await send(app, "DELETE", `/api/v1/budget-months/2026-09/categories/${rent.id}`, cookie);
    const august = await monthOf(app, cookie, "2026-08");
    const september = await monthOf(app, cookie, "2026-09");

    await archive(app, cookie, groceries.id);
    const archivedAugust = await monthOf(app, cookie, "2026-08");
    const archivedSeptember = await monthOf(app, cookie, "2026-09");
    await archive(app, cookie, groceries.id, false);

    expect(archivedAugust).toMatchObject({ categories: [{}, {}, { id: groceries.id, plannedCents: 60_000 }] });
    expect(archivedSeptember).toMatchObject({ categories: [{}, { id: groceries.id, plannedCents: 60_000 }] });
    expect(await monthOf(app, cookie, "2026-08")).toEqual(august);
    expect(await monthOf(app, cookie, "2026-09")).toEqual(september);
  });

  it("isn't copied into a new Budget Month", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, salary, rent, groceries } = await withCategories("Avery", "avery@example.com", context);
    await startMonth(app, cookie, "2026-08");
    await plan(app, cookie, "2026-08", groceries.id, 60_000);
    await archive(app, cookie, groceries.id);

    const september = await startMonth(app, cookie, "2026-09");

    expect(await september.json()).toMatchObject({
      categories: [{ id: salary.id }, { id: rent.id }],
    });
    expect(((await monthOf(app, cookie, "2026-09")) as { categories: unknown[] }).categories).toHaveLength(2);
  });

  it("isn't planned in the first Budget Month", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, salary, rent, groceries } = await withCategories("Avery", "avery@example.com", context);
    await archive(app, cookie, groceries.id);

    const august = await startMonth(app, cookie, "2026-08");

    const { categories } = (await august.json()) as { categories: { id: string }[] };
    expect(categories.map((category) => category.id)).toEqual([salary.id, rent.id]);
  });

  it("can't be added to a month's plan, but the plan lines it has can still change or go", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, groceries } = await withCategories("Avery", "avery@example.com", context);
    await startMonth(app, cookie, "2026-08");
    await startMonth(app, cookie, "2026-09");
    await send(app, "DELETE", `/api/v1/budget-months/2026-09/categories/${groceries.id}`, cookie);
    await archive(app, cookie, groceries.id);

    const added = await plan(app, cookie, "2026-09", groceries.id, 5_000);
    const changed = await plan(app, cookie, "2026-08", groceries.id, 40_000);
    const unplanned = await send(app, "DELETE", `/api/v1/budget-months/2026-08/categories/${groceries.id}`, cookie);

    expect(added.status).toBe(409);
    expect(await added.json()).toEqual({
      error: "category_archived",
      message: "This category is archived. Restore it before using it again.",
    });
    expect(changed.status).toBe(200);
    expect(await changed.json()).toMatchObject({ id: groceries.id, plannedCents: 40_000 });
    expect(unplanned.status).toBe(204);
    expect(await monthOf(app, cookie, "2026-09")).toMatchObject({ categories: [{}, {}] });
  });
});

describe("removing a Budget Month", () => {
  function remove(app: App, cookie: string, month: string) {
    return send(app, "DELETE", `/api/v1/budget-months/${month}`, cookie);
  }

  async function monthsOf(app: App, cookie: string) {
    const months = (await (await send(app, "GET", "/api/v1/budget-months", cookie)).json()) as { month: string }[];
    return months.map(({ month }) => month);
  }

  /** A Collection with a checking Account: a way to record an expense in it, which also carries the `collectionId`. */
  async function withAccount(app: App, cookie: string, collectionName: string) {
    const collection = (await (
      await send(app, "POST", "/api/v1/collections", cookie, { name: collectionName })
    ).json()) as Created;
    const account = (await (
      await send(app, "POST", "/api/v1/accounts", cookie, {
        name: `${collectionName} checking`,
        type: "checking",
        collectionId: collection.id,
      })
    ).json()) as Created;
    const spend = (date: string, categoryId: string) =>
      send(app, "POST", "/api/v1/transactions", cookie, {
        date,
        amountCents: 1_000,
        description: "x",
        categoryId,
        accountId: account.id,
      });
    return Object.assign(spend, { collectionId: collection.id });
  }

  it("tells the month's page how many of the Household's Transactions are dated in it, in every Collection view", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, rent, groceries } = await withCategories("Avery", "avery@example.com", context);
    const spendPersonal = await withAccount(app, cookie, "Personal");
    const spendBusiness = await withAccount(app, cookie, "Business");
    const spendSavings = await withAccount(app, cookie, "Savings");
    await startMonth(app, cookie, "2026-10");
    await startMonth(app, cookie, "2026-11");
    await spendPersonal("2026-10-01", rent.id);
    await spendBusiness("2026-10-31", groceries.id);
    await spendBusiness("2026-11-01", groceries.id);

    const whole = await monthOf(app, cookie, "2026-10");
    const personal = await monthOf(app, cookie, `2026-10?collectionId=${spendPersonal.collectionId}`);
    // Savings' own accounts have no Transactions in the month.
    const savings = await monthOf(app, cookie, `2026-10?collectionId=${spendSavings.collectionId}`);
    const november = await monthOf(app, cookie, "2026-11");

    expect(whole).toMatchObject({ transactionCount: 2 });
    expect(personal).toMatchObject({ transactionCount: 2, actuals: [{ categoryId: rent.id, actualCents: 1_000 }] });
    expect(savings).toMatchObject({ transactionCount: 2, actuals: [] });
    expect(november).toMatchObject({ transactionCount: 1 });
  });

  it("deletes the month and its plan, leaving every other month's plan, even one copied from it", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, rent, groceries } = await withCategories("Avery", "avery@example.com", context);
    await startMonth(app, cookie, "2026-08");
    await plan(app, cookie, "2026-08", rent.id, 180_000);
    await startMonth(app, cookie, "2026-09");
    await plan(app, cookie, "2026-09", groceries.id, 60_000);
    await startMonth(app, cookie, "2026-10");
    const august = await monthOf(app, cookie, "2026-08");
    const october = await monthOf(app, cookie, "2026-10");

    const removed = await remove(app, cookie, "2026-09");

    expect(removed.status).toBe(204);
    expect(await monthsOf(app, cookie)).toEqual(["2026-08", "2026-10"]);
    expect((await send(app, "GET", "/api/v1/budget-months/2026-09", cookie)).status).toBe(404);
    expect(await monthOf(app, cookie, "2026-08")).toEqual(august);
    expect(await monthOf(app, cookie, "2026-10")).toEqual(october);
    expect(october).toMatchObject({ categories: [{}, { plannedCents: 180_000 }, { plannedCents: 60_000 }] });
  });

  it("is refused with the count of Transactions dated in it, in every Collection, and nothing changes", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, rent, groceries } = await withCategories("Avery", "avery@example.com", context);
    const spendPersonal = await withAccount(app, cookie, "Personal");
    const spendBusiness = await withAccount(app, cookie, "Business");
    await startMonth(app, cookie, "2026-10");
    await plan(app, cookie, "2026-10", rent.id, 180_000);
    await spendPersonal("2026-10-01", rent.id);
    await spendBusiness("2026-10-31", groceries.id);
    const october = await monthOf(app, cookie, "2026-10");

    const refused = await remove(app, cookie, "2026-10");

    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: "month_has_transactions",
      message: "Has 2 transactions dated in it. Move or delete them to remove this month.",
      transactions: 2,
    });
    expect(await monthOf(app, cookie, "2026-10")).toEqual(october);
  });

  it("is refused for one Transaction in a Collection other than the first", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, groceries } = await withCategories("Avery", "avery@example.com", context);
    await withAccount(app, cookie, "Personal");
    const spendBusiness = await withAccount(app, cookie, "Business");
    await startMonth(app, cookie, "2026-10");
    await spendBusiness("2026-10-15", groceries.id);

    const refused = await remove(app, cookie, "2026-10");

    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: "month_has_transactions",
      message: "Has 1 transaction dated in it. Move or delete them to remove this month.",
      transactions: 1,
    });
  });

  it("isn't blocked by Transactions dated in the neighbouring months", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, groceries } = await withCategories("Avery", "avery@example.com", context);
    const spend = await withAccount(app, cookie, "Personal");
    await startMonth(app, cookie, "2026-10");
    await spend("2026-09-30", groceries.id);
    await spend("2026-11-01", groceries.id);

    const removed = await remove(app, cookie, "2026-10");

    expect(removed.status).toBe(204);
    expect(await monthsOf(app, cookie)).toEqual([]);
  });

  it("is not found for a month that wasn't started, or is another user's", async () => {
    const context = await setup();
    const { app } = context;
    const avery = await withCategories("Avery", "avery@example.com", context);
    const blake = await withCategories("Blake", "blake@example.com", context);
    await startMonth(app, avery.cookie, "2026-10");

    const unstarted = await remove(app, avery.cookie, "2026-11");
    const averys = await remove(app, blake.cookie, "2026-10");
    const signedOut = await remove(app, "", "2026-10");

    expect([unstarted.status, averys.status, signedOut.status]).toEqual([404, 404, 401]);
    expect(await unstarted.json()).toEqual({ error: "not_found" });
    expect(await averys.json()).toEqual({ error: "not_found" });
    expect(await monthsOf(app, avery.cookie)).toEqual(["2026-10"]);
  });

  it("leaves no plan behind: the next first month plans every active Category at zero", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, salary, rent, groceries } = await withCategories("Avery", "avery@example.com", context);
    await startMonth(app, cookie, "2026-08");
    await plan(app, cookie, "2026-08", rent.id, 180_000);
    await send(app, "DELETE", `/api/v1/budget-months/2026-08/categories/${groceries.id}`, cookie);
    await remove(app, cookie, "2026-08");

    const started = await startMonth(app, cookie, "2026-09");

    expect(await started.json()).toMatchObject({
      categories: [
        { id: salary.id, plannedCents: 0 },
        { id: rent.id, plannedCents: 0 },
        { id: groceries.id, plannedCents: 0 },
      ],
    });
  });

  it("lets a Category planned only in that month be deleted", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, rent } = await withCategories("Avery", "avery@example.com", context);
    await startMonth(app, cookie, "2026-08");
    await plan(app, cookie, "2026-08", rent.id, 180_000);
    await startMonth(app, cookie, "2026-09");
    await plan(app, cookie, "2026-09", rent.id, 0);
    const refused = await send(app, "DELETE", `/api/v1/categories/${rent.id}`, cookie);

    await remove(app, cookie, "2026-08");
    const deleted = await send(app, "DELETE", `/api/v1/categories/${rent.id}`, cookie);

    expect(refused.status).toBe(409);
    expect(deleted.status).toBe(204);
  });
});

import { schema } from "@adulting/database";
import { describe, expect, it } from "vitest";
import { origin, testApp } from "./test-helpers";

async function setup() {
  const base = await testApp();
  const { app, db } = base;

  /** Signs up and verifies a user, returning their session cookie. */
  async function signUp(name: string, email: string) {
    return (await base.signUp(name, email)).cookie;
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

function year(value: string, figures: { incomeCents?: number; expenseCents?: number; balances?: unknown[] } = {}) {
  return { year: value, incomeCents: 0, expenseCents: 0, balances: [], ...figures };
}

function saveYears(app: App, cookie: string, ...years: unknown[]) {
  return saveBaseline(app, cookie, { years });
}

/** The run comes oldest first. */
async function baselineYears(app: App, cookie: string) {
  const res = await send(app, "GET", "/api/v1/baseline", cookie);
  expect(res.status).toBe(200);
  return ((await res.json()) as { years: unknown[] }).years;
}

async function snapshotsOf(app: App, cookie: string, accountId: string) {
  const res = await send(app, "GET", `/api/v1/accounts/${accountId}`, cookie);
  return ((await res.json()) as { snapshots: unknown[] }).snapshots;
}

describe("baseline", () => {
  it("saves a year's totals and Dec 31 balances, telling an Account with no balance from one of 0", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking, card, brokerage } = await withAccounts("Avery", "avery@example.com", context);

    const res = await saveYears(
      app,
      cookie,
      year("2025", {
        incomeCents: 2_000_000,
        expenseCents: 1_800_000,
        balances: [
          { accountId: checking.id, amountCents: 450_000 },
          { accountId: brokerage.id, amountCents: 0 },
        ],
      }),
    );

    expect(res.status).toBe(200);
    const expected = {
      year: "2025",
      incomeCents: 2_000_000,
      expenseCents: 1_800_000,
      balances: [
        { accountId: checking.id, amountCents: 450_000 },
        { accountId: brokerage.id, amountCents: 0 },
      ],
    };
    expect(await res.json()).toEqual({ years: [expected] });
    expect(await baselineYears(app, cookie)).toEqual([expected]);
    expect(await snapshotsOf(app, cookie, checking.id)).toEqual([
      { id: expect.any(String), accountId: checking.id, date: "2025-12-31", amountCents: 450_000, baseline: true },
    ]);
    expect(await snapshotsOf(app, cookie, brokerage.id)).toMatchObject([
      { date: "2025-12-31", amountCents: 0, baseline: true },
    ]);
    expect(await snapshotsOf(app, cookie, card.id)).toEqual([]);
  });

  it("replaces the whole run: a kept year is updated in place, a new one added, and one left out removed with its balances", async () => {
    const context = await setup();
    const { app, db } = context;
    const { cookie, checking, card } = await withAccounts("Avery", "avery@example.com", context);
    await saveYears(
      app,
      cookie,
      year("2023", { balances: [{ accountId: checking.id, amountCents: 100 }] }),
      year("2024", {
        incomeCents: 100,
        balances: [
          { accountId: checking.id, amountCents: 200 },
          { accountId: card.id, amountCents: 30 },
        ],
      }),
    );
    const idOf = async (value: string) =>
      (await db.select().from(schema.baseline)).find((row) => row.year === value)?.id;
    const id2024 = await idOf("2024");

    // Given out of order: the answer is oldest first.
    const res = await saveYears(
      app,
      cookie,
      year("2025", { incomeCents: 300, balances: [{ accountId: checking.id, amountCents: 300 }] }),
      year("2024", { incomeCents: 150, balances: [{ accountId: checking.id, amountCents: 250 }] }),
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      years: [
        { year: "2024", incomeCents: 150, expenseCents: 0, balances: [{ accountId: checking.id, amountCents: 250 }] },
        { year: "2025", incomeCents: 300, expenseCents: 0, balances: [{ accountId: checking.id, amountCents: 300 }] },
      ],
    });
    expect(await idOf("2024")).toBe(id2024);
    expect(await idOf("2023")).toBeUndefined();
    // 2023's balance went with it, and the card's cleared 2024 balance is gone.
    expect(await snapshotsOf(app, cookie, checking.id)).toMatchObject([
      { date: "2025-12-31", amountCents: 300, baseline: true },
      { date: "2024-12-31", amountCents: 250, baseline: true },
    ]);
    expect(await snapshotsOf(app, cookie, card.id)).toEqual([]);
  });

  it("takes 1 to 3 consecutive years, each listed once", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie } = await withAccounts("Avery", "avery@example.com", context);

    const refused = [
      await saveYears(app, cookie),
      await saveYears(app, cookie, year("2022"), year("2023"), year("2024"), year("2025")),
      await saveYears(app, cookie, year("2024"), year("2024")),
      await saveYears(app, cookie, year("2023"), year("2025")),
      await saveYears(app, cookie, year("25")),
    ];

    expect(refused.map((res) => res.status)).toEqual([400, 400, 400, 400, 400]);
    expect(JSON.stringify(await refused[1]!.json())).toContain("Enter at most 3 Baseline years.");
    expect(JSON.stringify(await refused[3]!.json())).toContain("Baseline years must be consecutive, each listed once.");
    expect(await baselineYears(app, cookie)).toEqual([]);
    expect((await saveYears(app, cookie, year("2024"), year("2023"), year("2025"))).status).toBe(200);
  });

  it("must end before the first Budget Month's year, though a gap is allowed", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie } = await withAccounts("Avery", "avery@example.com", context);
    await send(app, "POST", "/api/v1/budget-months", cookie, { month: "2026-03" });

    const overlapping = await saveYears(app, cookie, year("2025"), year("2026"));

    expect(overlapping.status).toBe(409);
    expect(await overlapping.json()).toEqual({
      error: "baseline_overlaps_budget",
      year: "2026",
      message: "Your budget already covers 2026, so it can't have a Baseline. Remove 2026 and save again.",
    });
    // Named by the year the Budget starts in, not the run's newest.
    const past = await saveYears(app, cookie, year("2025"), year("2026"), year("2027"));
    expect(await past.json()).toMatchObject({ error: "baseline_overlaps_budget", year: "2026" });
    expect(await baselineYears(app, cookie)).toEqual([]);
    expect((await saveYears(app, cookie, year("2023"))).status).toBe(200);
    expect((await saveYears(app, cookie, year("2024"), year("2025"))).status).toBe(200);
  });

  describe("starting a Budget Month in or before a Baseline year", () => {
    const startMonth = (app: App, cookie: string, month: string, dropBaselineYears?: string[]) =>
      send(app, "POST", "/api/v1/budget-months", cookie, { month, dropBaselineYears });
    const yearsLeft = async (app: App, cookie: string) =>
      ((await baselineYears(app, cookie)) as { year: string }[]).map((each) => each.year);

    async function withThreeYears() {
      const context = await setup();
      const { app } = context;
      const { cookie, checking } = await withAccounts("Avery", "avery@example.com", context);
      const balances = (amountCents: number) => [{ accountId: checking.id, amountCents }];
      await saveYears(
        app,
        cookie,
        year("2023", { balances: balances(300) }),
        year("2024", { balances: balances(400) }),
        year("2025", { incomeCents: 9, balances: balances(500) }),
      );
      return { app, cookie, checking };
    }

    it("is refused, naming every Baseline year from the month's year on, and all of them for an older month", async () => {
      const { app, cookie } = await withThreeYears();

      const inNewest = await startMonth(app, cookie, "2025-12");

      expect(inNewest.status).toBe(409);
      expect(await inNewest.json()).toEqual({
        error: "month_drops_baseline",
        years: ["2025"],
        message: expect.any(String),
      });
      expect(await (await startMonth(app, cookie, "2024-01")).json()).toMatchObject({ years: ["2024", "2025"] });
      expect(await (await startMonth(app, cookie, "2019-06")).json()).toMatchObject({
        years: ["2023", "2024", "2025"],
      });
      expect(await yearsLeft(app, cookie)).toEqual(["2023", "2024", "2025"]);
      expect((await startMonth(app, cookie, "2026-01")).status).toBe(201);
    });

    it("removes the years once they're confirmed, keeping their Dec 31 balances as ordinary snapshots", async () => {
      const { app, cookie, checking } = await withThreeYears();

      const res = await startMonth(app, cookie, "2024-06", ["2025", "2024"]);

      expect(res.status).toBe(201);
      expect(await res.json()).toMatchObject({ month: "2024-06" });
      expect(await yearsLeft(app, cookie)).toEqual(["2023"]);
      const snapshots = await snapshotsOf(app, cookie, checking.id);
      expect(snapshots).toMatchObject([
        { date: "2025-12-31", amountCents: 500, baseline: false },
        { date: "2024-12-31", amountCents: 400, baseline: false },
        { date: "2023-12-31", amountCents: 300, baseline: true },
      ]);
      const { id } = snapshots[0] as { id: string };
      expect((await send(app, "PATCH", `/api/v1/balance-snapshots/${id}`, cookie, { amountCents: 1 })).status).toBe(
        200,
      );
    });

    it("is refused again with the current years when the confirmed ones are stale or wrong, changing nothing", async () => {
      const { app, cookie, checking } = await withThreeYears();

      for (const confirmed of [[], ["2025"], ["2023", "2024", "2025"], ["2024", "2024"], ["2023", "2025"]]) {
        const res = await startMonth(app, cookie, "2024-06", confirmed);
        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ error: "month_drops_baseline", years: ["2024", "2025"] });
      }

      expect(await yearsLeft(app, cookie)).toEqual(["2023", "2024", "2025"]);
      expect(await snapshotsOf(app, cookie, checking.id)).toMatchObject([
        { baseline: true },
        { baseline: true },
        { baseline: true },
      ]);
      expect((await send(app, "GET", "/api/v1/budget-months/2024-06", cookie)).status).toBe(404);
    });

    it("goes ahead when the confirmed years have since been removed, as there's nothing left to confirm", async () => {
      const { app, cookie } = await withThreeYears();
      await send(app, "DELETE", "/api/v1/baseline", cookie);

      expect((await startMonth(app, cookie, "2025-06", ["2025"])).status).toBe(201);
    });

    it("leaves another Household's Baselines alone", async () => {
      const context = await setup();
      const { app } = context;
      const avery = await withAccounts("Avery", "avery@example.com", context);
      const blake = await withAccounts("Blake", "blake@example.com", context);
      await saveYears(app, avery.cookie, year("2025"));
      await saveYears(
        app,
        blake.cookie,
        year("2025", { balances: [{ accountId: blake.checking.id, amountCents: 7 }] }),
      );

      expect((await startMonth(app, avery.cookie, "2025-06", ["2025"])).status).toBe(201);

      expect(await yearsLeft(app, blake.cookie)).toEqual(["2025"]);
      expect(await snapshotsOf(app, blake.cookie, blake.checking.id)).toMatchObject([{ baseline: true }]);
    });
  });

  it("removes every year with its balances, leaving the Account's own snapshots", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking } = await withAccounts("Avery", "avery@example.com", context);
    await send(app, "POST", "/api/v1/balance-snapshots", cookie, {
      accountId: checking.id,
      date: "2026-01-31",
      amountCents: 1,
    });
    await saveYears(
      app,
      cookie,
      year("2024", { balances: [{ accountId: checking.id, amountCents: 400_000 }] }),
      year("2025", { balances: [{ accountId: checking.id, amountCents: 450_000 }] }),
    );

    expect((await send(app, "DELETE", "/api/v1/baseline", cookie)).status).toBe(204);

    expect(await baselineYears(app, cookie)).toEqual([]);
    expect(await snapshotsOf(app, cookie, checking.id)).toMatchObject([{ date: "2026-01-31", baseline: false }]);
    expect((await send(app, "DELETE", "/api/v1/baseline", cookie)).status).toBe(404);
  });

  it("keeps its balances from being changed or deleted as ordinary snapshots", async () => {
    const context = await setup();
    const { app } = context;
    const { cookie, checking } = await withAccounts("Avery", "avery@example.com", context);
    await saveYears(app, cookie, year("2025", { balances: [{ accountId: checking.id, amountCents: 450_000 }] }));
    const [{ id }] = (await snapshotsOf(app, cookie, checking.id)) as [{ id: string }];

    const edited = await send(app, "PATCH", `/api/v1/balance-snapshots/${id}`, cookie, { amountCents: 1 });
    const deleted = await send(app, "DELETE", `/api/v1/balance-snapshots/${id}`, cookie);

    expect([edited.status, deleted.status]).toEqual([409, 409]);
    expect(await deleted.json()).toMatchObject({ error: "baseline_balance" });
    expect(await snapshotsOf(app, cookie, checking.id)).toMatchObject([{ amountCents: 450_000, baseline: true }]);
  });

  it("refuses another user's Account, a negative amount owed, and an Account with its own Dec 31 balance, naming its year", async () => {
    const context = await setup();
    const { app } = context;
    const avery = await withAccounts("Avery", "avery@example.com", context);
    const blake = await withAccounts("Blake", "blake@example.com", context);
    await send(app, "POST", "/api/v1/balance-snapshots", avery.cookie, {
      accountId: avery.checking.id,
      date: "2024-12-31",
      amountCents: 1,
    });
    const withBalance = (accountId: string, amountCents: number) =>
      saveYears(app, avery.cookie, year("2024", { balances: [{ accountId, amountCents }] }), year("2025"));

    const results = [
      await withBalance(blake.checking.id, 1),
      await withBalance(avery.card.id, -1),
      await withBalance(avery.checking.id, 1),
    ];

    expect(results.map((res) => res.status)).toEqual([404, 400, 409]);
    expect(await results[2]!.json()).toEqual({
      error: "baseline_date_taken",
      year: "2024",
      accountId: avery.checking.id,
      message:
        "An account already has a balance of its own on Dec 31, 2024. Delete that balance, or leave the account's 2024 Baseline balance blank.",
    });
    expect(await baselineYears(app, avery.cookie)).toEqual([]);
    expect(await baselineYears(app, blake.cookie)).toEqual([]);
    // Its 2025 balance is free.
    expect(
      (
        await saveYears(
          app,
          avery.cookie,
          year("2025", { balances: [{ accountId: avery.checking.id, amountCents: 1 }] }),
        )
      ).status,
    ).toBe(200);
  });

  it("is deleted with its Household", async () => {
    const context = await setup();
    const { app, db } = context;
    const { cookie, checking } = await withAccounts("Avery", "avery@example.com", context);
    await saveYears(app, cookie, year("2025", { balances: [{ accountId: checking.id, amountCents: 450_000 }] }));

    await db.delete(schema.household);

    expect(await db.select().from(schema.baseline)).toEqual([]);
    expect(await db.select().from(schema.balanceSnapshot)).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { yearLabel } from "./budget-month";
import { yearTotals } from "./year-totals";

const noCashFlow = { categories: [], plans: [], actuals: [] };

describe("year label", () => {
  it("is the year alone when its Budget Months run from January to December", () => {
    expect(yearLabel("2026", ["2026-01", "2026-02", "2026-12"])).toBe("2026");
  });

  it("shows the months covered when the year is partial", () => {
    expect(yearLabel("2026", ["2026-12", "2026-10", "2026-11"])).toBe("2026 (Oct–Dec)");
    expect(yearLabel("2027", ["2027-01", "2027-03"])).toBe("2027 (Jan–Mar)");
  });

  it("names a single month once", () => {
    expect(yearLabel("2026", ["2026-10"])).toBe("2026 (Oct)");
  });
});

describe("year totals: balance movements", () => {
  it("changes each Account by the year's last snapshot against the prior year's last, or else the year's first", () => {
    const { balances } = yearTotals({
      year: "2026",
      months: ["2026-10", "2026-11", "2026-12"],
      ...noCashFlow,
      accounts: [
        {
          id: "savings",
          name: "Savings",
          type: "savings",
          snapshots: [
            { date: "2025-06-01", amountCents: 400_000 },
            { date: "2025-12-01", amountCents: 500_000 },
            { date: "2026-03-01", amountCents: 550_000 },
            { date: "2026-12-01", amountCents: 650_000 },
            // The next year's, so not in this one.
            { date: "2027-01-01", amountCents: 999_999 },
          ],
        },
        {
          // Opened during the year: it changes from its first snapshot.
          id: "card",
          name: "Card",
          type: "credit_card",
          snapshots: [
            { date: "2026-11-01", amountCents: 300_000 },
            { date: "2026-04-01", amountCents: 400_000 },
          ],
        },
        // No snapshot this year: last year's carries forward, unchanged.
        { id: "home", name: "Home", type: "property", snapshots: [{ date: "2024-12-31", amountCents: 40_000_000 }] },
        // No snapshot by the year's end.
        { id: "brokerage", name: "Brokerage", type: "investment", snapshots: [{ date: "2027-02-01", amountCents: 1 }] },
      ],
    });

    expect(balances.accounts).toEqual([
      {
        id: "savings",
        name: "Savings",
        type: "savings",
        balanceCents: 650_000,
        date: "2026-12-01",
        baseline: false,
        changeCents: 150_000,
        sinceDate: "2025-12-01",
        sinceBaseline: false,
      },
      {
        id: "card",
        name: "Card",
        type: "credit_card",
        balanceCents: 300_000,
        date: "2026-11-01",
        baseline: false,
        changeCents: -100_000,
        sinceDate: "2026-04-01",
        sinceBaseline: false,
      },
      {
        id: "home",
        name: "Home",
        type: "property",
        balanceCents: 40_000_000,
        date: "2024-12-31",
        baseline: false,
        changeCents: 0,
        sinceDate: "2024-12-31",
        sinceBaseline: false,
      },
      {
        id: "brokerage",
        name: "Brokerage",
        type: "investment",
        balanceCents: null,
        date: null,
        baseline: false,
        changeCents: null,
        sinceDate: null,
        sinceBaseline: false,
      },
    ]);
  });

  it("totals the balances and changes by type, and as assets, debt and net worth", () => {
    const { balances } = yearTotals({
      year: "2026",
      months: ["2026-01"],
      ...noCashFlow,
      accounts: [
        { id: "checking", name: "Checking", type: "checking", snapshots: [{ date: "2025-12-31", amountCents: 100_000 }, { date: "2026-12-31", amountCents: 130_000 }] },
        { id: "joint", name: "Joint", type: "checking", snapshots: [{ date: "2025-12-01", amountCents: 50_000 }, { date: "2026-12-01", amountCents: 40_000 }] },
        { id: "card", name: "Card", type: "credit_card", snapshots: [{ date: "2025-12-31", amountCents: 80_000 }, { date: "2026-12-31", amountCents: 20_000 }] },
        { id: "loan", name: "Loan", type: "loan", snapshots: [] },
      ],
    });

    expect(balances.types).toEqual([
      { type: "checking", balanceCents: 170_000, changeCents: 20_000 },
      { type: "credit_card", balanceCents: 20_000, changeCents: -60_000 },
      // Its only Account has no balance, so nothing changed that can be shown.
      { type: "loan", balanceCents: 0, changeCents: null },
    ]);
    expect(balances).toMatchObject({
      assetsCents: 170_000,
      debtCents: 20_000,
      netWorthCents: 150_000,
      change: { assetsCents: 20_000, debtCents: -60_000, netWorthCents: 80_000 },
    });
  });
});

describe("year totals: cash flow", () => {
  const categories = [
    { id: "salary", name: "Salary", type: "income" as const },
    { id: "gift", name: "Gifts", type: "income" as const },
    { id: "rent", name: "Rent", type: "expense" as const },
    { id: "fuel", name: "Fuel", type: "expense" as const },
    { id: "unused", name: "Unused", type: "expense" as const },
  ];

  it("sums each Category's planned amounts over the year's months against its actual for the year", () => {
    const { categories: byType } = yearTotals({
      year: "2026",
      months: ["2026-11", "2026-12"],
      categories,
      plans: [
        // November
        { categoryId: "salary", plannedCents: 500_000 },
        { categoryId: "rent", plannedCents: 200_000 },
        { categoryId: "fuel", plannedCents: 10_000 },
        // December
        { categoryId: "salary", plannedCents: 550_000 },
        { categoryId: "rent", plannedCents: 200_000 },
      ],
      actuals: [
        { categoryId: "salary", actualCents: 1_060_000 },
        { categoryId: "gift", actualCents: 5_000 },
        { categoryId: "rent", actualCents: 400_000 },
      ],
      accounts: [],
    });

    expect(byType.income).toEqual({
      lines: [
        { id: "salary", name: "Salary", type: "income", planned: true, plannedCents: 1_050_000, actualCents: 1_060_000, differenceCents: 10_000 },
        // Never planned this year, but it has Transactions.
        { id: "gift", name: "Gifts", type: "income", planned: false, plannedCents: 0, actualCents: 5_000, differenceCents: 5_000 },
      ],
      plannedCents: 1_050_000,
      actualCents: 1_065_000,
      differenceCents: 15_000,
    });
    expect(byType.expense.lines.map((line) => [line.id, line.plannedCents, line.actualCents])).toEqual([
      ["rent", 400_000, 400_000],
      ["fuel", 10_000, 0],
    ]);
  });

  it("is the year's income, expenses and the savings they leave, apart from any balance", () => {
    const { cashFlow } = yearTotals({
      year: "2026",
      months: ["2026-12"],
      categories,
      plans: [],
      actuals: [
        { categoryId: "salary", actualCents: 600_000 },
        { categoryId: "rent", actualCents: 450_000 },
        { categoryId: "fuel", actualCents: 200_000 },
      ],
      accounts: [{ id: "checking", name: "Checking", type: "checking", snapshots: [{ date: "2026-12-31", amountCents: 1 }] }],
    });

    expect(cashFlow).toEqual({ incomeCents: 600_000, expenseCents: 650_000, savingsCents: -50_000 });
  });
});

describe("year totals: Baseline", () => {
  const baselineEnd = { date: "2025-12-31", baseline: true };

  it("changes an Account from its Baseline balance when it has no snapshot of its own before the year", () => {
    const { balances } = yearTotals({
      year: "2026",
      months: ["2026-01"],
      ...noCashFlow,
      accounts: [
        {
          id: "savings",
          name: "Savings",
          type: "savings",
          snapshots: [
            { ...baselineEnd, amountCents: 500_000 },
            { date: "2026-03-01", amountCents: 550_000 },
            { date: "2026-12-01", amountCents: 650_000 },
          ],
        },
      ],
    });

    expect(balances.accounts).toEqual([
      {
        id: "savings",
        name: "Savings",
        type: "savings",
        balanceCents: 650_000,
        date: "2026-12-01",
        baseline: false,
        changeCents: 150_000,
        sinceDate: "2025-12-31",
        sinceBaseline: true,
      },
    ]);
  });

  it("changes an Account with a Baseline balance of 0 from zero, and one with none from the year's first snapshot", () => {
    const { balances } = yearTotals({
      year: "2026",
      months: ["2026-01"],
      ...noCashFlow,
      accounts: [
        // Opened during 2026, entered in the Baseline as 0.
        {
          id: "brokerage",
          name: "Brokerage",
          type: "investment",
          snapshots: [{ ...baselineEnd, amountCents: 0 }, { date: "2026-06-01", amountCents: 20_000 }, { date: "2026-12-01", amountCents: 30_000 }],
        },
        // Opened during 2026, left out of the Baseline.
        {
          id: "joint",
          name: "Joint",
          type: "checking",
          snapshots: [{ date: "2026-06-01", amountCents: 20_000 }, { date: "2026-12-01", amountCents: 30_000 }],
        },
      ],
    });

    expect(balances.accounts.map(({ id, changeCents, sinceDate, sinceBaseline }) => [id, changeCents, sinceDate, sinceBaseline])).toEqual([
      ["brokerage", 30_000, "2025-12-31", true],
      ["joint", 10_000, "2026-06-01", false],
    ]);
  });

  it("measures a later year from the Baseline balance when the Account has no snapshot since it, and marks a balance that is the Baseline's", () => {
    const { balances } = yearTotals({
      year: "2027",
      months: ["2027-01"],
      ...noCashFlow,
      accounts: [
        { id: "home", name: "Home", type: "property", snapshots: [{ date: "2024-12-31", baseline: true, amountCents: 40_000_000 }] },
      ],
    });

    expect(balances.accounts[0]).toMatchObject({
      balanceCents: 40_000_000,
      date: "2024-12-31",
      baseline: true,
      changeCents: 0,
      sinceBaseline: true,
    });
  });

  it("compares the year's cash flow with the Baseline's income and expenses when given one, however partial either is", () => {
    const { comparison, label } = yearTotals({
      year: "2026",
      months: ["2026-10", "2026-11", "2026-12"],
      categories: [{ id: "salary", name: "Salary", type: "income" }],
      plans: [],
      actuals: [{ categoryId: "salary", actualCents: 600_000 }],
      accounts: [],
      baseline: { startMonth: "2025-08", incomeCents: 2_000_000, expenseCents: 2_300_000 },
    });

    expect(label).toBe("2026 (Oct–Dec)");
    expect(comparison).toEqual({
      label: "2025 (Aug–Dec)",
      cashFlow: { incomeCents: 2_000_000, expenseCents: 2_300_000, savingsCents: -300_000 },
    });
  });

  it("has no comparison without a Baseline", () => {
    expect(yearTotals({ year: "2026", months: ["2026-01"], ...noCashFlow, accounts: [] }).comparison).toBeNull();
  });
});

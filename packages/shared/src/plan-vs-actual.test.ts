import { describe, expect, it } from "vitest";
import { planVsActual } from "./plan-vs-actual";

const salary = { id: "salary", name: "Salary", type: "income", archived: false } as const;
const bonus = { id: "bonus", name: "Bonus", type: "income", archived: false } as const;
const rent = { id: "rent", name: "Rent", type: "expense", archived: false } as const;
const groceries = { id: "groceries", name: "Groceries", type: "expense", archived: false } as const;
const gifts = { id: "gifts", name: "Gifts", type: "expense", archived: false } as const;

const categories = [salary, bonus, rent, groceries, gifts];

describe("planned vs actual for a Budget Month", () => {
  it("compares each planned Category with what its Transactions add up to", () => {
    const result = planVsActual({
      categories,
      plan: [
        { ...salary, plannedCents: 500_000 },
        { ...rent, plannedCents: 180_000 },
        { ...groceries, plannedCents: 60_000 },
      ],
      actuals: [
        { categoryId: "salary", actualCents: 510_000 },
        { categoryId: "rent", actualCents: 180_000 },
        { categoryId: "groceries", actualCents: 72_550 },
      ],
    });

    expect(result.income).toEqual({
      lines: [{ ...salary, planned: true, plannedCents: 500_000, actualCents: 510_000, differenceCents: 10_000 }],
      plannedCents: 500_000,
      actualCents: 510_000,
      differenceCents: 10_000,
    });
    expect(result.expense).toEqual({
      lines: [
        { ...rent, planned: true, plannedCents: 180_000, actualCents: 180_000, differenceCents: 0 },
        { ...groceries, planned: true, plannedCents: 60_000, actualCents: 72_550, differenceCents: 12_550 },
      ],
      plannedCents: 240_000,
      actualCents: 252_550,
      differenceCents: 12_550,
    });
  });

  it("shows nothing spent yet as an actual of zero", () => {
    const result = planVsActual({ categories, plan: [{ ...rent, plannedCents: 180_000 }], actuals: [] });

    expect(result.expense.lines).toEqual([
      { ...rent, planned: true, plannedCents: 180_000, actualCents: 0, differenceCents: -180_000 },
    ]);
    expect(result.income).toEqual({ lines: [], plannedCents: 0, actualCents: 0, differenceCents: 0 });
  });

  it("counts Transactions in a Category the month didn't plan for, after the planned ones", () => {
    const result = planVsActual({
      categories,
      plan: [{ ...groceries, plannedCents: 60_000 }],
      actuals: [
        { categoryId: "gifts", actualCents: 4_500 },
        { categoryId: "rent", actualCents: 180_000 },
        { categoryId: "groceries", actualCents: 10_000 },
      ],
    });

    // Unplanned ones follow in the Budget's Category order.
    expect(result.expense.lines).toEqual([
      { ...groceries, planned: true, plannedCents: 60_000, actualCents: 10_000, differenceCents: -50_000 },
      { ...rent, planned: false, plannedCents: 0, actualCents: 180_000, differenceCents: 180_000 },
      { ...gifts, planned: false, plannedCents: 0, actualCents: 4_500, differenceCents: 4_500 },
    ]);
    expect(result.expense).toMatchObject({ plannedCents: 60_000, actualCents: 194_500, differenceCents: 134_500 });
  });

  it("marks the lines of an archived Category, planned or not", () => {
    const magazines = { id: "magazines", name: "Magazines", type: "expense", archived: true } as const;
    const fuel = { id: "fuel", name: "Fuel", type: "expense", archived: true } as const;
    const result = planVsActual({
      categories: [...categories, magazines, fuel],
      plan: [
        { ...magazines, plannedCents: 1_500 },
        { ...rent, plannedCents: 180_000 },
      ],
      actuals: [{ categoryId: "fuel", actualCents: 3_000 }],
    });

    expect(result.expense.lines.map(({ id, archived }) => ({ id, archived }))).toEqual([
      { id: "magazines", archived: true },
      { id: "rent", archived: false },
      { id: "fuel", archived: true },
    ]);
  });
});

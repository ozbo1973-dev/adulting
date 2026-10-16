import { addMonths, type CategoryType } from "@adulting/shared";
import { createBudgetMonth, planCategory } from "../budget-months";
import { createCategory } from "../categories";
import type { SeedPart } from ".";

/** The demo Categories and what the first seeded month plans for each, in cents. */
const categories: [name: string, type: CategoryType, plannedCents: number][] = [
  ["Salary", "income", 620_000],
  ["Rental income", "income", 210_000],
  ["Mortgage", "expense", 245_000],
  ["Rental mortgage", "expense", 128_000],
  ["Groceries", "expense", 85_000],
  ["Utilities", "expense", 32_000],
  ["Credit card payment", "expense", 60_000],
  ["Fuel", "expense", 24_000],
  ["Dining out", "expense", 30_000],
];

/** Changes to the plan in each later month (by months after the first), as each month starts as a copy. */
const changes: Record<number, Record<string, number>> = {
  1: { Groceries: 90_000, "Dining out": 25_000 },
  2: { Salary: 640_000, Utilities: 28_000 },
};

const MONTHS = 3;

/** Income and expense Categories, and the last three Budget Months ending this month, with planned amounts. */
export const seedBudgetMonths: SeedPart = async ({ db, userId, today }) => {
  const ids = new Map<string, string>();
  for (const [name, type] of categories) ids.set(name, (await createCategory(db, userId, { name, type })).id);

  const thisMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  for (let index = 0; index < MONTHS; index++) {
    const month = addMonths(thisMonth, index - (MONTHS - 1));
    await createBudgetMonth(db, userId, { month });
    const planned =
      index === 0
        ? Object.fromEntries(categories.map(([name, , plannedCents]) => [name, plannedCents]))
        : (changes[index] ?? {});
    for (const [name, plannedCents] of Object.entries(planned)) {
      await planCategory(db, userId, month, ids.get(name)!, { plannedCents });
    }
  }
};

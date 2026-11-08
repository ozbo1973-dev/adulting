import { addMonths, type CategoryType } from "@adulting/shared";
import { createBudgetMonth, planCategory, unplanCategory } from "../budget-months";
import { createCategory, listCategories, updateCategory } from "../categories";
import type { SeedPart } from ".";

/** The Category the demo user stopped using before this month, archived once its Transactions are seeded. */
export const ARCHIVED_CATEGORY = "Magazine subscription";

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
  [ARCHIVED_CATEGORY, "expense", 1_500],
];

/**
 * Changes to the plan in each later month (by months after the first), as each month starts as a copy; null takes a
 * Category out of that month's plan.
 */
const changes: Record<number, Record<string, number | null>> = {
  1: { Groceries: 90_000, "Dining out": 25_000 },
  2: { Salary: 640_000, Utilities: 28_000, [ARCHIVED_CATEGORY]: null },
};

const MONTHS = 3;

/** Income and expense Categories, and the last three Budget Months ending this month, with planned amounts. */
export const seedBudgetMonths: SeedPart = async ({ db, householdId, thisMonth }) => {
  const ids = new Map<string, string>();
  for (const [name, type] of categories) ids.set(name, (await createCategory(db, householdId, { name, type })).id);

  for (let index = 0; index < MONTHS; index++) {
    const month = addMonths(thisMonth, index - (MONTHS - 1));
    await createBudgetMonth(db, householdId, { month });
    const planned =
      index === 0
        ? Object.fromEntries(categories.map(([name, , plannedCents]) => [name, plannedCents]))
        : (changes[index] ?? {});
    for (const [name, plannedCents] of Object.entries(planned)) {
      if (plannedCents === null) await unplanCategory(db, householdId, month, ids.get(name)!);
      else await planCategory(db, householdId, month, ids.get(name)!, { plannedCents });
    }
  }
};

/** Archives the Category the demo user stopped using; its past planned amounts and Transactions stay. */
export const seedArchivedCategory: SeedPart = async ({ db, userId, householdId }) => {
  const category = (await listCategories(db, householdId)).find((candidate) => candidate.name === ARCHIVED_CATEGORY);
  if (!category) throw new Error(`no seeded category "${ARCHIVED_CATEGORY}"`);
  await updateCategory(db, { userId, householdId }, category.id, { archived: true });
};

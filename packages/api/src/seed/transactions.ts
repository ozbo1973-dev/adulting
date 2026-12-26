import { addMonths } from "@adulting/shared";
import { getBudget } from "../budget";
import { isFailure } from "../failure";
import { listCategories } from "../categories";
import { createTransaction } from "../transactions";
import { ARCHIVED_CATEGORY } from "./budget-months";
import type { SeedPart } from ".";

type SeededTransaction = {
  day: number;
  description: string;
  category: string;
  account: string;
  amountCents: number;
  /** Bills and pay are the same each month; everyday spending moves around. */
  varies?: boolean;
  /** Only before this month: its Category was given up, and is archived. */
  pastOnly?: boolean;
  /** For a card or loan payment, the liability Account it paid. */
  paid?: string;
};

/** One month of the demo user's cash in and out, by day of the month. */
const month: SeededTransaction[] = [
  { day: 1, description: "Payroll deposit", category: "Salary", account: "Wells Fargo Joint", amountCents: 620_000 },
  {
    day: 1,
    description: "Maple Street tenant rent",
    category: "Rental income",
    account: "Rental Checking",
    amountCents: 210_000,
  },
  {
    day: 1,
    description: "Home mortgage payment",
    category: "Mortgage",
    account: "Wells Fargo Joint",
    amountCents: 245_000,
    paid: "Home Mortgage",
  },
  {
    day: 5,
    description: "Rental mortgage payment",
    category: "Rental mortgage",
    account: "Rental Checking",
    amountCents: 128_000,
    paid: "Rental Mortgage",
  },
  {
    day: 4,
    description: "The Atlantic",
    category: ARCHIVED_CATEGORY,
    account: "Wells Fargo Joint",
    amountCents: 1_499,
    pastOnly: true,
  },
  {
    day: 6,
    description: "Safeway",
    category: "Groceries",
    account: "Wells Fargo Joint",
    amountCents: 18_734,
    varies: true,
  },
  {
    day: 12,
    description: "Xcel Energy",
    category: "Utilities",
    account: "Wells Fargo Joint",
    amountCents: 14_210,
    varies: true,
  },
  {
    day: 14,
    description: "Citi card autopay",
    category: "Credit card payment",
    account: "Wells Fargo Joint",
    amountCents: 58_250,
    varies: true,
    paid: "Joint Citi Card",
  },
  { day: 18, description: "Shell", category: "Fuel", account: "Wells Fargo Joint", amountCents: 5_412, varies: true },
  {
    day: 20,
    description: "King Soopers",
    category: "Groceries",
    account: "Wells Fargo Joint",
    amountCents: 23_118,
    varies: true,
  },
  {
    day: 22,
    description: "Denver Water",
    category: "Utilities",
    account: "Wells Fargo Joint",
    amountCents: 8_890,
    varies: true,
  },
  {
    day: 26,
    description: "Pho 79",
    category: "Dining out",
    account: "Wells Fargo Joint",
    amountCents: 6_475,
    varies: true,
  },
  {
    day: 27,
    description: "Costco",
    category: "Groceries",
    account: "Wells Fargo Joint",
    amountCents: 31_560,
    varies: true,
  },
];

/** How everyday spending in each seeded month compares with the first, so actuals differ from the plan. */
const variation = [1, 1.08, 0.94];

/**
 * Transactions over the last three months ending today (matching the seeded Budget Months), with
 * mortgage and card payments linked to the liability Accounts they paid.
 */
export const seedTransactions: SeedPart = async ({ db, householdId, today, thisMonth }) => {
  const accounts = (await getBudget(db, householdId)).collections.flatMap((collection) => collection.accounts);
  const categories = await listCategories(db, householdId);
  const accountId = (name: string) => {
    const account = accounts.find((candidate) => candidate.name === name);
    if (!account) throw new Error(`no seeded account "${name}"`);
    return account.id;
  };
  const categoryId = (name: string) => {
    const category = categories.find((candidate) => candidate.name === name);
    if (!category) throw new Error(`no seeded category "${name}"`);
    return category.id;
  };

  for (const [index, factor] of variation.entries()) {
    const seededMonth = addMonths(thisMonth, index - (variation.length - 1));
    for (const transaction of month) {
      // Nothing yet for the rest of this month, nor at all in the archived Category.
      if (seededMonth === thisMonth && (transaction.day > today.getDate() || transaction.pastOnly)) continue;
      const result = await createTransaction(db, householdId, {
        date: `${seededMonth}-${String(transaction.day).padStart(2, "0")}`,
        amountCents: transaction.varies ? Math.round(transaction.amountCents * factor) : transaction.amountCents,
        description: transaction.description,
        categoryId: categoryId(transaction.category),
        accountId: accountId(transaction.account),
        liabilityAccountId: transaction.paid === undefined ? null : accountId(transaction.paid),
      });
      if (isFailure(result)) throw new Error(`couldn't seed "${transaction.description}": ${result.error}`);
    }
  }
};

// Year Totals: one calendar year of the Budget. Cash flow (income, expenses, savings) comes from
// Transactions and balance movements from Balance Snapshots; the two are never combined (ADR 0001).
import { ACCOUNT_TYPES, type AccountType } from "./account-types";
import type { CategoryType } from "./category-types";
import { netWorth, type NetWorthAccount, type NetWorthChange, type NetWorthLine } from "./net-worth";
import { planVsActual, type ActualLine, type ComparedTotals } from "./plan-vs-actual";

const shortMonth = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short" });

function monthName(month: string) {
  return shortMonth.format(new Date(`${month}-01T00:00:00Z`));
}

/**
 * A year for people, from the Budget Months it has ("YYYY-MM", in any order): "2026" when they run from
 * January to December, and otherwise with the months covered, e.g. "2026 (Oct–Dec)".
 */
export function yearLabel(year: string, months: readonly string[]) {
  const sorted = [...months].sort();
  const first = sorted[0];
  const last = sorted.at(-1);
  if (first === undefined || last === undefined || (first === `${year}-01` && last === `${year}-12`)) return year;
  return first === last ? `${year} (${monthName(first)})` : `${year} (${monthName(first)}–${monthName(last)})`;
}

/** One type's Accounts added up: their balances, and their changes; null when none of them has a balance. */
export type YearTypeTotal = { type: AccountType; balanceCents: number; changeCents: number | null };

/** How the Accounts' balances moved over the year, from Balance Snapshots alone. */
export type YearBalances = {
  /** Each Account, in the order given, with its balance at the year's end and its change over the year. */
  accounts: NetWorthLine[];
  /** Each type with Accounts, in `ACCOUNT_TYPES` order. */
  types: YearTypeTotal[];
  assetsCents: number;
  debtCents: number;
  netWorthCents: number;
  change: NetWorthChange;
};

/** The year's money in and out, from Transactions alone. */
export type YearCashFlow = {
  incomeCents: number;
  expenseCents: number;
  /** Income minus expenses. */
  savingsCents: number;
};

export type YearTotals = {
  year: string;
  /** The year for people, with the months covered when partial (`yearLabel`). */
  label: string;
  /** The year's Budget Months, oldest first. */
  months: string[];
  cashFlow: YearCashFlow;
  /**
   * Each Category's planned amounts summed over the year's Budget Months against its Transactions in the
   * year: those planned in any month, in the order given, then any others with Transactions.
   */
  categories: Record<CategoryType, ComparedTotals>;
  balances: YearBalances;
};

function sum(cents: number[]) {
  return cents.reduce((total, each) => total + each, 0);
}

/**
 * One calendar year's totals. An Account's change over the year is its last snapshot on or before Dec 31
 * against the prior year's last; one with no snapshot before the year changes from the year's first.
 */
export function yearTotals({
  year,
  months,
  categories,
  plans,
  actuals,
  accounts,
}: {
  /** "YYYY". */
  year: string;
  /** The year's Budget Months, "YYYY-MM", in any order. */
  months: readonly string[];
  /** Every Category in the Budget, in the order they are listed. */
  categories: readonly { id: string; name: string; type: CategoryType }[];
  /** Each planned amount in each of the year's Budget Months. */
  plans: readonly { categoryId: string; plannedCents: number }[];
  /** What each Category's Transactions dated in the months the year's Budget Months cover add up to. */
  actuals: readonly ActualLine[];
  /** The Accounts in view, with their Balance Snapshots in any order. */
  accounts: readonly NetWorthAccount[];
}): YearTotals {
  const plannedOf = new Map<string, number>();
  for (const { categoryId, plannedCents } of plans) {
    plannedOf.set(categoryId, (plannedOf.get(categoryId) ?? 0) + plannedCents);
  }
  const byType = planVsActual({
    categories,
    plan: categories.flatMap((category) =>
      plannedOf.has(category.id) ? [{ ...category, plannedCents: plannedOf.get(category.id)! }] : [],
    ),
    actuals,
  });
  const incomeCents = byType.income.actualCents;
  const expenseCents = byType.expense.actualCents;

  const worth = netWorth({ asOf: `${year}-12-31`, since: `${Number(year) - 1}-12-31`, accounts });
  const types = ACCOUNT_TYPES.flatMap((type): YearTypeTotal[] => {
    const ofType = worth.accounts.filter((line) => line.type === type);
    if (ofType.length === 0) return [];
    const known = ofType.filter((line) => line.changeCents !== null);
    return [
      {
        type,
        balanceCents: sum(ofType.map((line) => line.balanceCents ?? 0)),
        changeCents: known.length === 0 ? null : sum(known.map((line) => line.changeCents!)),
      },
    ];
  });
  return {
    year,
    label: yearLabel(year, months),
    months: [...months].sort(),
    cashFlow: { incomeCents, expenseCents, savingsCents: incomeCents - expenseCents },
    categories: byType,
    balances: {
      accounts: worth.accounts,
      types,
      assetsCents: worth.assetsCents,
      debtCents: worth.debtCents,
      netWorthCents: worth.netWorthCents,
      change: worth.change,
    },
  };
}

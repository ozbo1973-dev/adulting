import type { Database } from "@adulting/database";
import { addMonths, investments, isInvestmentType, lastDayOf, netWorth, type Investments } from "@adulting/shared";
import type { InvestmentsView } from "@adulting/validation";
import { withSnapshotsUpTo } from "./balance-snapshots";
import { accountsWhere } from "./budget";

/** The Household's Investment, Retirement and Insurance Accounts, in every Collection. */
export async function investmentAccounts(db: Database, householdId: string) {
  return (await accountsWhere(db, householdId)).flatMap(({ id, name, type }) =>
    isInvestmentType(type) ? [{ id, name, type }] : [],
  );
}

/** The Household's Investment, Retirement and Insurance Accounts' balances on `date`, by `investments`. */
export async function getInvestments(db: Database, householdId: string, { date }: InvestmentsView): Promise<Investments> {
  const accounts = await investmentAccounts(db, householdId);
  return investments({ asOf: date, accounts: await withSnapshotsUpTo(db, accounts, date) });
}

/** The Investments total at a month's end and how it moved since the end of the month before. */
export type InvestmentsMonthEnd = { totalCents: number; changeCents: number };

/**
 * The Household's Investment, Retirement and Insurance Accounts' total at the end of `month` ("YYYY-MM"), as the
 * Investments page shows it on that day, and its change since the month before's end by the Net Worth page's rule:
 * an Account first recorded during the month changes from its first balance. Null while none of them has a balance.
 */
export async function getInvestmentsMonthEnd(
  db: Database,
  householdId: string,
  month: string,
): Promise<InvestmentsMonthEnd | null> {
  const asOf = lastDayOf(month);
  const accounts = await withSnapshotsUpTo(db, await investmentAccounts(db, householdId), asOf);
  const { assetsCents, accounts: lines, change } = netWorth({ asOf, since: lastDayOf(addMonths(month, -1)), accounts });
  if (lines.every((line) => line.balanceCents === null)) return null;
  // Every type in view is an asset.
  return { totalCents: assetsCents, changeCents: change.assetsCents };
}

import {
  accountKind,
  addMonths,
  balanceAsOf,
  lastDayOf,
  monthOf,
  type AccountType,
  type DatedBalance,
} from "@adulting/shared";

/** How many month-ends a series covers at most, ending with this month's. */
const SERIES_MONTHS = 12;

/** The signed total of some Accounts' balances at the end of `month` ("YYYY-MM"), in cents. */
export type MonthEndPoint = { month: string; cents: number };

/**
 * The signed total of `accounts`' balances at each month-end, by the Net Worth page's rule: each Account's latest
 * Balance Snapshot by then, Baselines included, liabilities subtracted; one with none by then isn't counted. Up to
 * the last SERIES_MONTHS month-ends, ending with `month`'s, from the first month with any balance; empty with none.
 * The accounts are any of one Household's, as the caller picks them (all of them for net worth, the investment ones
 * for Investments), each with its snapshots up to at least the end of `month`.
 */
export function monthEndSeries(
  accounts: readonly { type: AccountType; snapshots: readonly DatedBalance[] }[],
  month: string,
): MonthEndPoint[] {
  const end = lastDayOf(month);
  const dates = accounts.flatMap((account) => account.snapshots.flatMap(({ date }) => (date <= end ? [date] : [])));
  if (dates.length === 0) return [];
  // ISO dates and months sort as strings.
  const firstWithBalance = monthOf(dates.reduce((first, date) => (date < first ? date : first)));
  const earliest = addMonths(month, 1 - SERIES_MONTHS);
  const points: MonthEndPoint[] = [];
  for (let each = firstWithBalance > earliest ? firstWithBalance : earliest; each <= month; each = addMonths(each, 1)) {
    const asOf = lastDayOf(each);
    let cents = 0;
    for (const { type, snapshots } of accounts) {
      const latest = balanceAsOf(snapshots, asOf);
      if (latest) cents += accountKind(type) === "liability" ? -latest.amountCents : latest.amountCents;
    }
    points.push({ month: each, cents });
  }
  return points;
}

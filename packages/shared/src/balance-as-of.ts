// How an Account's balance on a date comes from its Balance Snapshots (ADR 0001): the latest snapshot
// on or before the date, so with no newer snapshot the last one carries forward unchanged.

/**
 * A Balance Snapshot's date is a calendar date, "YYYY-MM-DD"; amounts are in cents. `baseline` marks one the
 * user entered as their Baseline's Dec 31 balance.
 */
export type DatedBalance = { date: string; amountCents: number; baseline?: boolean };

/** The snapshot that gives the balance on `date`, or undefined before the first one. */
export function balanceAsOf<T extends DatedBalance>(snapshots: readonly T[], date: string): T | undefined {
  let latest: T | undefined;
  for (const snapshot of snapshots) {
    // ISO calendar dates sort as strings.
    if (snapshot.date <= date && (latest === undefined || snapshot.date > latest.date)) latest = snapshot;
  }
  return latest;
}

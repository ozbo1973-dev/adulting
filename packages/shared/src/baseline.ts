// A Baseline: figures a user enters for one full calendar year before their first Budget Month. A Household has
// up to 3, for consecutive years. Its balances close on Dec 31; it never overlaps a Budget Month.

export const BASELINE_LABEL = "Baseline (entered by you)";

export const BASELINE_NOTE = "Baseline figures are entered by you, not calculated from transactions.";

export function baselineDate(year: string) {
  return `${year}-12-31`;
}

/** A Budget with a month ("YYYY-MM") in or before a Baseline's year can't keep that Baseline. */
export function monthReachesBaseline(year: string, month: string) {
  return month <= `${year}-12`;
}

export const BASELINE_MAX_YEARS = 3;

/** `run` is ordered oldest first. */
export function newestBaseline<T extends { year: string }>(run: readonly T[]): T | undefined {
  return run.at(-1);
}

export function baselineFor<T extends { year: string }>(run: readonly T[], year: string): T | undefined {
  return run.find((baseline) => baseline.year === year);
}

export function previousYear(year: string) {
  return String(Number(year) - 1);
}

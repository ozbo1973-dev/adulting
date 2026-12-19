// A Baseline: figures a user enters for one full calendar year before their first Budget Month. A Household has
// up to 3, for consecutive years. Its balances close on Dec 31; it never overlaps a Budget Month.

/** How Baseline figures are marked wherever they appear. */
export const BASELINE_LABEL = "Baseline (entered by you)";

/** The note that goes with them. */
export const BASELINE_NOTE = "Baseline figures are entered by you, not calculated from transactions.";

/** The date a Baseline's balances close on: Dec 31 of its year ("YYYY"), "YYYY-MM-DD". */
export function baselineDate(year: string) {
  return `${year}-12-31`;
}

/** Whether a Budget with the month `month` ("YYYY-MM") reaches the Baseline for `year` ("YYYY"), so can't keep it: one in or before its year. */
export function monthReachesBaseline(year: string, month: string) {
  return month <= `${year}-12`;
}

/** The most past years a Household can enter a Baseline for. */
export const BASELINE_MAX_YEARS = 3;

/** The newest Baseline in a run ordered oldest first, or undefined when there's none. */
export function newestBaseline<T extends { year: string }>(run: readonly T[]): T | undefined {
  return run.at(-1);
}

/** The Baseline in a run for `year` ("YYYY"), or undefined when the run doesn't cover it. */
export function baselineFor<T extends { year: string }>(run: readonly T[], year: string): T | undefined {
  return run.find((baseline) => baseline.year === year);
}

/** The year before `year`, both "YYYY". */
export function previousYear(year: string) {
  return String(Number(year) - 1);
}

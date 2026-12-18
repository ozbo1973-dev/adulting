// The Baseline: figures a user enters for the calendar year before their first Budget Month, or a
// later-starting part of it. Its balances close on Dec 31; it never overlaps a Budget Month.
import { yearLabel } from "./budget-month";

/** How Baseline figures are marked wherever they appear. */
export const BASELINE_LABEL = "Baseline (entered by you)";

/** The note that goes with them. */
export const BASELINE_NOTE = "Baseline figures are entered by you, not calculated from transactions.";

/** The Baseline's year, "YYYY", from its start month, "YYYY-MM". */
export function baselineYear(startMonth: string) {
  return startMonth.slice(0, 4);
}

/** The Baseline for people, with the months covered when it starts after January, e.g. "2024 (Aug–Dec)". */
export function baselineLabel(startMonth: string) {
  const year = baselineYear(startMonth);
  return yearLabel(year, [startMonth, `${year}-12`]);
}

/** The date its balances close on: Dec 31 of its year, "YYYY-MM-DD". */
export function baselineDate(startMonth: string) {
  return `${baselineYear(startMonth)}-12-31`;
}

/** Whether a Baseline starting `startMonth` keeps a Budget Month `month` ("YYYY-MM") from existing: one in or before its year. */
export function baselineBlocksMonth(startMonth: string, month: string) {
  return month <= `${baselineYear(startMonth)}-12`;
}

/** The most past years a Household can enter a Baseline for. */
export const BASELINE_MAX_YEARS = 3;

/** The newest Baseline in a run ordered oldest first, or undefined when there's none. */
export function newestBaseline<T extends { startMonth: string }>(run: readonly T[]): T | undefined {
  return run.at(-1);
}

/** The Baseline in a run for `year` ("YYYY"), or undefined when the run doesn't cover it. */
export function baselineFor<T extends { startMonth: string }>(run: readonly T[], year: string): T | undefined {
  return run.find((baseline) => baselineYear(baseline.startMonth) === year);
}

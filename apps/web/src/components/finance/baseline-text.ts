// What the Baseline pages say about a run of Baselines, one year or several. A plain module, so server pages can
// use it. Each run is ordered oldest first, and non-empty unless said otherwise.

import { formatMonth, previousYear } from "@adulting/shared";

type Run = readonly { year: string }[];

/** The run's years, "2025" or "2023–2025". */
function span(run: Run) {
  const first = run[0]?.year;
  const last = run.at(-1)?.year;
  return first === last ? `${last}` : `${first}–${last}`;
}

/** "Your Baselines cover 2023–2025." or, for one year, "Your Baseline covers 2025." */
export function baselineCovers(run: Run) {
  return run.length > 1 ? `Your Baselines cover ${span(run)}.` : `Your Baseline covers ${span(run)}.`;
}

/** The link to the Baseline page once there is one. */
export function editBaselineLabel(run: Run) {
  return run.length > 1 ? "Edit your Baselines" : "Edit your Baseline";
}

/** The question asked before "Remove all years". */
export function removeAllConfirmation(run: Run) {
  return run.length > 1
    ? `Remove your Baselines for ${span(run)} and their Dec 31 balances?`
    : `Remove your ${span(run)} Baseline and its Dec 31 balances?`;
}

/** The question asked before starting `month` ("YYYY-MM") when that removes the Baselines for `years`, oldest first. */
export function dropBaselinesConfirmation(month: string, years: readonly string[]) {
  const named = years.length > 1 ? `${years.slice(0, -1).join(", ")} and ${years.at(-1)}` : `${years[0]}`;
  const removed =
    years.length > 1
      ? `your ${named} Baselines will be removed. Their income and expense totals are deleted; their Dec 31 balances stay as balance snapshots.`
      : `your ${named} Baseline will be removed. Its income and expense totals are deleted; its Dec 31 balances stay as balance snapshots.`;
  return { title: `Start your budget in ${formatMonth(month)}?`, body: `Your budget will cover ${named}, so ${removed}` };
}

/** What Year Totals' Baseline prompt says, and its button. */
export type BaselinePromptText = { title: string; body: string; action: string };

/**
 * Year Totals' prompt for a run of Baselines, empty or not, and the Budget's first year, "YYYY": with none, to add one; when the newest
 * is older than the year just before the Budget, to add that year. Otherwise, however few years the run has, none.
 */
export function baselinePrompt(run: Run, firstBudgetYear: string): BaselinePromptText | null {
  const newest = run.at(-1)?.year;
  const yearBeforeBudget = previousYear(firstBudgetYear);
  if (newest === undefined) {
    return {
      title: "Add a Baseline",
      body: "A Baseline is your figures for a year before you started: each account’s balance on Dec 31, and that year’s income and expenses. Add up to 3 years. Your first year is compared with the year just before it.",
      action: "Add a Baseline",
    };
  }
  if (newest >= yearBeforeBudget) return null;
  return {
    title: `Add a ${yearBeforeBudget} Baseline`,
    body: `Your newest Baseline is ${newest}, but your budget starts in ${firstBudgetYear}, so ${firstBudgetYear} has no year to compare with. Add ${yearBeforeBudget} to compare it.`,
    action: `Add ${yearBeforeBudget}`,
  };
}

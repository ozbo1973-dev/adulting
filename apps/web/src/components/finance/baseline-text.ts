// What the Baseline pages say about a run of Baselines, one year or several. A plain module, so server pages can
// use it. Each run is non-empty and ordered oldest first.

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

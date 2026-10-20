import { BASELINE_LABEL, BASELINE_NOTE } from "@adulting/shared";

/** Marks a figure the user entered as their Baseline, wherever it appears. */
export function BaselineMark() {
  return (
    <span title={BASELINE_NOTE} className="rounded-sm bg-muted px-1 text-xs text-muted-foreground">
      {BASELINE_LABEL}
    </span>
  );
}

/** The note that goes with Baseline figures: they weren't calculated from Transactions. */
export function BaselineNote() {
  return <p className="text-xs text-muted-foreground">{BASELINE_NOTE}</p>;
}

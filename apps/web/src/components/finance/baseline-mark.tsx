import { BASELINE_LABEL, BASELINE_NOTE } from "@adulting/shared";
import { Badge } from "@/components/ui/badge";

/** Marks a figure the user entered as their Baseline, wherever it appears. */
export function BaselineMark() {
  return (
    <Badge variant="secondary" title={BASELINE_NOTE} className="font-normal">
      {BASELINE_LABEL}
    </Badge>
  );
}

/** The note that goes with Baseline figures: they weren't calculated from Transactions. */
export function BaselineNote() {
  return <p className="text-xs text-muted-foreground">{BASELINE_NOTE}</p>;
}

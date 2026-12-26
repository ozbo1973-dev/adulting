import { BASELINE_LABEL, BASELINE_NOTE } from "@adulting/shared";
import { Badge } from "@/components/ui/badge";

export function BaselineMark() {
  return (
    <Badge variant="secondary" title={BASELINE_NOTE} className="font-normal">
      {BASELINE_LABEL}
    </Badge>
  );
}

export function BaselineNote() {
  return <p className="text-xs text-muted-foreground">{BASELINE_NOTE}</p>;
}

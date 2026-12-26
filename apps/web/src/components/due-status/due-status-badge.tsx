import type { DueStatus } from "@adulting/shared";
import { Badge } from "@/components/ui/badge";
import { dueStatusBadgeVariant, dueStatusLabels } from "./due-status-text";

export function DueStatusBadge({ status }: { status: DueStatus }) {
  return <Badge variant={dueStatusBadgeVariant(status)}>{dueStatusLabels[status]}</Badge>;
}

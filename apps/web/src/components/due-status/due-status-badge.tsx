import type { DueStatus } from "@adulting/shared";
import { Badge } from "@/components/ui/badge";
import { dueStatusBadgeVariant, dueStatusLabels } from "./due-status-text";

/** A Maintenance Item's or a Due Date's status as a Badge, the same on their pages and on Reminders. */
export function DueStatusBadge({ status }: { status: DueStatus }) {
  return <Badge variant={dueStatusBadgeVariant(status)}>{dueStatusLabels[status]}</Badge>;
}

import type { DueStatus } from "@adulting/shared";
import { Badge } from "@/components/ui/badge";
import { dueStatusBadgeVariant, dueStatusLabels } from "./vehicle-text";

/** A Maintenance Item's status as a Badge, the same on a Vehicle's page and on Reminders. */
export function DueStatusBadge({ status }: { status: DueStatus }) {
  return <Badge variant={dueStatusBadgeVariant(status)}>{dueStatusLabels[status]}</Badge>;
}

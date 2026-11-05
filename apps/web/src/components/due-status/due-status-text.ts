import type { DueStatus } from "@adulting/shared";
import type { VariantProps } from "class-variance-authority";
import type { badgeVariants } from "@/components/ui/badge";

// How a Due status reads, for a Maintenance Item or a Due Date, in a plain module so server components can use it too.

/** How each status reads. */
export const dueStatusLabels: Record<DueStatus, string> = {
  overdue: "Overdue",
  due_soon: "Due soon",
  not_due: "Not due yet",
  unscheduled: "No due point yet",
  done: "Done",
};

/**
 * The Badge variant each status shows as, on a Vehicle's page, the Due Dates page and Reminders alike: Due Soon is
 * always a warning and Overdue always destructive.
 */
export function dueStatusBadgeVariant(status: DueStatus): VariantProps<typeof badgeVariants>["variant"] {
  switch (status) {
    case "due_soon":
      return "warning";
    case "overdue":
      return "destructive";
    case "not_due":
      return "secondary";
    case "unscheduled":
    case "done":
      return "outline";
  }
}

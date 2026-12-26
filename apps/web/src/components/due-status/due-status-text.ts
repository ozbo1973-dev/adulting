import type { DueStatus } from "@adulting/shared";
import type { VariantProps } from "class-variance-authority";
import type { badgeVariants } from "@/components/ui/badge";

// A plain module, so server components can use it too.

export const dueStatusLabels: Record<DueStatus, string> = {
  overdue: "Overdue",
  due_soon: "Due soon",
  not_due: "Not due yet",
  unscheduled: "No due point yet",
  done: "Done",
};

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

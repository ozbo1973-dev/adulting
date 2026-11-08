import type { DashboardDueDate } from "@adulting/api";
import { formatCalendarDate } from "@adulting/shared";

/**
 * A dashboard Due Date's date line: "Was due Aug 5, 2026 and 2 more dates" when it's Overdue, "Due Oct 22, 2026"
 * when it's Due Soon; with " · Autopay" when it has Autopay.
 */
export function dueDateLine({
  status,
  date,
  moreDates,
  autopay,
}: Pick<DashboardDueDate, "status" | "date" | "moreDates" | "autopay">) {
  const more = moreDates === 0 ? "" : ` and ${moreDates} more ${moreDates === 1 ? "date" : "dates"}`;
  const when = status === "due_soon" ? `Due ${formatCalendarDate(date)}` : `Was due ${formatCalendarDate(date)}${more}`;
  return autopay ? `${when} · Autopay` : when;
}

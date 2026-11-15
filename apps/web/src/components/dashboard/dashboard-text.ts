import type { Dashboard, DashboardDueDate } from "@adulting/api";
import { formatCalendarDate, formatCents } from "@adulting/shared";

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

/** This Budget Month's income and expense, planned against actual. */
export type BudgetPlan = NonNullable<Dashboard["finance"]["monthSummary"]>["plan"];

/**
 * The Budget chart read out: "Income: $5,000.00 planned, $4,800.00 actual. Expense: $3,500.00 planned, $3,900.00
 * actual."
 */
export function budgetPlanText({ income, expense }: BudgetPlan) {
  const line = (label: string, { plannedCents, actualCents }: BudgetPlan["income"]) =>
    `${label}: ${formatCents(plannedCents)} planned, ${formatCents(actualCents)} actual.`;
  return `${line("Income", income)} ${line("Expense", expense)}`;
}

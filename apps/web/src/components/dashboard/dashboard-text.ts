import type { Dashboard, DashboardDueDate } from "@adulting/api";
import { formatCalendarDate, formatCents, formatMonth } from "@adulting/shared";

/** One point of a dashboard line chart: an amount at a month-end. */
export type MonthEndPoint = Dashboard["finance"]["netWorthSeries"][number];

const wholeDollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/**
 * A line chart's text version for screen readers, from its first and last months and amounts:
 * "Net worth, June to November: $41,200 to $48,900"; with the years when the line crosses one; or
 * "Net worth, November: $48,900" for a single point. Empty when there are no points.
 */
export function lineChartText(label: string, series: readonly MonthEndPoint[]) {
  const first = series[0];
  const last = series.at(-1);
  if (!first || !last) return "";
  const amount = (cents: number) => wholeDollars.format(cents / 100);
  const sameYear = first.month.slice(0, 4) === last.month.slice(0, 4);
  const monthName = (month: string) => (sameYear ? formatMonth(month).replace(/ \d{4}$/, "") : formatMonth(month));
  if (series.length === 1) return `${label}, ${monthName(first.month)}: ${amount(first.cents)}`;
  return `${label}, ${monthName(first.month)} to ${monthName(last.month)}: ${amount(first.cents)} to ${amount(last.cents)}`;
}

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

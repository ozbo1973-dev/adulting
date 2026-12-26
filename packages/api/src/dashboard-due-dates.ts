import type { DueSoonOrOverdue } from "@adulting/shared";
import type { DueDate } from "./due-dates";

/**
 * `date` is its earliest Overdue date, with `moreDates` Overdue after it, or the date it's Due Soon for, with
 * `moreDates` 0.
 */
export type DashboardDueDate = {
  id: string;
  title: string;
  amountCents: number | null;
  autopay: boolean;
  status: DueSoonOrOverdue;
  date: string;
  moreDates: number;
};

function dashboardRow({ id, title, amountCents, autopay, status, overdueDates, dates }: DueDate) {
  const row = { id, title, amountCents, autopay };
  if (status === "overdue") {
    const [date, ...more] = overdueDates;
    return date === undefined ? undefined : { ...row, status, date, moreDates: more.length };
  }
  if (status === "due_soon") {
    // Its status is by its next date not marked paid, which is later than `nextDate` when that's paid early.
    const date = dates.find((shown) => shown.status === "due_soon")?.date;
    return date === undefined ? undefined : { ...row, status, date, moreDates: 0 };
  }
  return undefined;
}

/** The Overdue ones first, then the Due Soon, each earliest date first, and the order given breaking ties. */
export function dashboardDueDates(dueDates: DueDate[]): DashboardDueDate[] {
  const rows = dueDates.flatMap((dueDate) => dashboardRow(dueDate) ?? []);
  // Sorted again, as `listDueDates` leaves its Overdue ones in creation order; a stable sort, so that breaks ties.
  return rows.sort(
    (a, b) => Number(b.status === "overdue") - Number(a.status === "overdue") || a.date.localeCompare(b.date),
  );
}

// The due rules for Maintenance Items: when each is next due, and whether it's Due Soon or Overdue.
import { daysBetween } from "./calendar-date";
import type { DatedMileage } from "./mileage";

/** How a Maintenance Item repeats: from when it was last completed, on a fixed date, or not at all. */
export const MAINTENANCE_REPEATS = ["from_completion", "fixed_date", "one_time"] as const;

export type MaintenanceRepeat = (typeof MAINTENANCE_REPEATS)[number];

/** What a Maintenance Item's due point is worked out from. Dates are "YYYY-MM-DD". */
export type MaintenanceSchedule = {
  repeat: MaintenanceRepeat;
  intervalMonths: number | null;
  intervalMiles: number | null;
  /** When it was last completed; for a one-time item, when it was done. */
  lastDoneDate: string | null;
  lastDoneMileage: number | null;
  /**
   * The due point set directly. Repeating from completion, it overrides the calculation until the item is
   * next completed; on a fixed date it's the date the item falls due; one-time, it's the single due point.
   */
  dueDate: string | null;
  dueMileage: number | null;
};

/** When a Maintenance Item is next due, by date, mileage or both; `overridden` when set directly over the calculation. */
export type NextDue = { date: string | null; mileage: number | null; overridden: boolean };

/** The calendar date `count` months after `date`, on the month's last day when it's shorter (Jan 31 → Feb 28). */
export function addMonthsToDate(date: string, count: number) {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const index = year * 12 + (month - 1) + count;
  const targetYear = Math.floor(index / 12);
  const targetMonth = (index % 12) + 1;
  // Day 0 of the following month is this month's last day.
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  return `${targetYear}-${String(targetMonth).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}

/** When `schedule` is next due; undefined once a one-time item is done. */
export function nextDue(schedule: MaintenanceSchedule): NextDue | undefined {
  const { repeat, intervalMonths, intervalMiles, lastDoneDate, lastDoneMileage, dueDate, dueMileage } = schedule;
  switch (repeat) {
    case "fixed_date":
      // Completing it moves the date on by the interval, so the date set is always the one it falls due.
      return { date: dueDate, mileage: null, overridden: false };
    case "one_time":
      return lastDoneDate === null ? { date: dueDate, mileage: dueMileage, overridden: false } : undefined;
    case "from_completion":
      break;
  }
  const date = lastDoneDate !== null && intervalMonths !== null ? addMonthsToDate(lastDoneDate, intervalMonths) : null;
  const mileage = lastDoneMileage !== null && intervalMiles !== null ? lastDoneMileage + intervalMiles : null;
  return {
    date: dueDate ?? date,
    mileage: dueMileage ?? mileage,
    overridden: dueDate !== null || dueMileage !== null,
  };
}

/**
 * What completing an item on `done` (a Service Record's date and mileage) changes in its schedule: repeating from
 * completion, it's next due from then and a due point set directly is cleared; on a fixed date, the date it falls
 * due moves on by its interval, however early or late it was done; a one-time item is done. Undefined when `done`
 * is earlier than the item's last completion, as when logging old history, which changes nothing; on a fixed date,
 * also when it's no later than the last (the date has moved on for that day) or a whole interval or more before
 * the date it falls due (the completion that set that date, or an earlier one).
 */
export function completeMaintenance(schedule: MaintenanceSchedule, done: DatedMileage): Partial<MaintenanceSchedule> | undefined {
  const { repeat, intervalMonths, lastDoneDate, dueDate } = schedule;
  // ISO calendar dates sort as strings.
  if (lastDoneDate !== null && done.date < lastDoneDate) return undefined;
  const lastDone = { lastDoneDate: done.date, lastDoneMileage: done.mileage };
  switch (repeat) {
    case "from_completion":
      return { ...lastDone, dueDate: null, dueMileage: null };
    case "fixed_date": {
      if (dueDate === null || intervalMonths === null) return lastDone;
      if (done.date === lastDoneDate || done.date <= addMonthsToDate(dueDate, -intervalMonths)) return undefined;
      return { ...lastDone, dueDate: addMonthsToDate(dueDate, intervalMonths) };
    }
    case "one_time":
      return lastDone;
  }
}

/** How close to its due point a Maintenance Item may get before it's Due Soon, unless the user sets their own. */
export const DEFAULT_DUE_SOON_WINDOW = { days: 30, miles: 500 };

export type DueSoonWindow = typeof DEFAULT_DUE_SOON_WINDOW;

/**
 * Where a Maintenance Item stands: Overdue once either due point passes, Due Soon within the window of
 * either, otherwise not due; unscheduled with no due point, and done once a one-time item is.
 */
export type DueStatus = "overdue" | "due_soon" | "not_due" | "unscheduled" | "done";

/** The Due statuses a record is called out for, a Maintenance Item or a Due Date: Due Soon and Overdue. */
export type DueSoonOrOverdue = Extract<DueStatus, "due_soon" | "overdue">;

/**
 * Where an item `next` due stands on `today` (its Vehicle's latest `mileage`, or null with no reading). Mileage
 * goes by the latest reading alone, with no projection, so without a reading only the date counts.
 */
export function dueStatus(
  next: NextDue | undefined,
  { today, mileage, window }: { today: string; mileage: number | null; window: DueSoonWindow },
): DueStatus {
  if (next === undefined) return "done";
  if (next.date === null && next.mileage === null) return "unscheduled";
  const daysLeft = next.date === null ? undefined : daysBetween(today, next.date);
  const milesLeft = next.mileage === null || mileage === null ? undefined : next.mileage - mileage;
  if ((daysLeft !== undefined && daysLeft < 0) || (milesLeft !== undefined && milesLeft < 0)) return "overdue";
  if ((daysLeft !== undefined && daysLeft <= window.days) || (milesLeft !== undefined && milesLeft <= window.miles)) {
    return "due_soon";
  }
  return "not_due";
}

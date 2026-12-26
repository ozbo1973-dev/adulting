import { daysBetween } from "./calendar-date";
import type { DueStatus } from "./due-status";
import type { DatedMileage } from "./mileage";

export const MAINTENANCE_REPEATS = ["from_completion", "fixed_date", "one_time"] as const;

export type MaintenanceRepeat = (typeof MAINTENANCE_REPEATS)[number];

/** Dates are "YYYY-MM-DD". */
export type MaintenanceSchedule = {
  repeat: MaintenanceRepeat;
  intervalMonths: number | null;
  intervalMiles: number | null;
  /** For a one-time item, when it was done. */
  lastDoneDate: string | null;
  lastDoneMileage: number | null;
  /**
   * The due point set directly. Repeating from completion, it overrides the calculation until the item is
   * next completed; on a fixed date it's the date the item falls due; one-time, it's the single due point.
   */
  dueDate: string | null;
  dueMileage: number | null;
};

/** `overridden` when set directly over the calculation. */
export type NextDue = { date: string | null; mileage: number | null; overridden: boolean };

/** On the month's last day when it's shorter (Jan 31 → Feb 28). */
export function addMonthsToDate(date: string, count: number) {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const index = year * 12 + (month - 1) + count;
  const targetYear = Math.floor(index / 12);
  const targetMonth = (index % 12) + 1;
  // Day 0 of the following month is this month's last day.
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  return `${targetYear}-${String(targetMonth).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}

/** Undefined once a one-time item is done. */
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
 * `done` is a Service Record's date and mileage. On a fixed date, the date it falls due moves on by its interval,
 * however early or late it was done. Undefined when `done` is earlier than the item's last completion, as when
 * logging old history, which changes nothing; on a fixed date, also when it's no later than the last (the date has
 * moved on for that day) or a whole interval or more before the date it falls due (the completion that set that
 * date, or an earlier one).
 */
export function completeMaintenance(
  schedule: MaintenanceSchedule,
  done: DatedMileage,
): Partial<MaintenanceSchedule> | undefined {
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

/** Used unless the user sets their own. */
export const DEFAULT_DUE_SOON_WINDOW = { days: 30, miles: 500 };

export type DueSoonWindow = typeof DEFAULT_DUE_SOON_WINDOW;

/**
 * Mileage goes by the Vehicle's latest reading alone, with no projection, so without a reading only the date
 * counts.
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

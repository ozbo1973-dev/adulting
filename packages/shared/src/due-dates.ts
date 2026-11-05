// Finance Due Dates: when each falls due, when its Reminders are sent, and what they say.

import { instantIn } from "./appointment-ics";
import type { ReminderSend, ReminderText } from "./appointment-reminders";
import { addDays, calendarDateIn, daysBetween, formatCalendarDate } from "./calendar-date";
import { addMonthsToDate, type DueSoonOrOverdue } from "./maintenance";
import { formatCents } from "./money";

/** How a Due Date repeats, when it does: on the same day each month, or each year. */
export const DUE_DATE_REPEATS = ["monthly", "yearly"] as const;

export type DueDateRepeat = (typeof DUE_DATE_REPEATS)[number];

/** When a Due Date falls due: its first date ("YYYY-MM-DD"), and how it repeats from there, if it does. */
export type DueDateSchedule = { date: string; repeat: DueDateRepeat | null };

const MONTHS_PER_REPEAT: Record<DueDateRepeat, number> = { monthly: 1, yearly: 12 };

/**
 * Each date a Due Date falls due from `from` to `until`, both included, earliest first. A repeat counts each one from
 * the first date, so one on the 31st falls on a shorter month's last day and back on the 31st after (Jan 31, Feb 28,
 * Mar 31), and one on Feb 29 falls on Feb 28 in the years without one.
 */
export function dueDateOccurrences({ date, repeat }: DueDateSchedule, from: string, until: string): string[] {
  if (repeat === null) return date >= from && date <= until ? [date] : [];
  const step = MONTHS_PER_REPEAT[repeat];
  // Skips the whole months before `from`, rather than walking every one since the first date.
  const [fromYear, fromMonth] = from.split("-").map(Number) as [number, number];
  const [year, month] = date.split("-").map(Number) as [number, number];
  const monthsBefore = (fromYear - year) * 12 + (fromMonth - month);
  let count = Math.max(0, Math.floor(monthsBefore / step) - 1);
  const occurrences: string[] = [];
  for (;;) {
    const occurrence = addMonthsToDate(date, count * step);
    if (occurrence > until) return occurrences;
    if (occurrence >= from) occurrences.push(occurrence);
    count += 1;
  }
}

/** A Due Date's first occurrence on or after `today`, or undefined once it has none still to come. */
export function nextDueDateOccurrence(schedule: DueDateSchedule, today: string): string | undefined {
  // None comes before the first date, and a repeat occurs within a year of any day after it.
  const from = schedule.date > today ? schedule.date : today;
  return dueDateOccurrences(schedule, from, addDays(from, 366))[0];
}

/**
 * What a Due Date's Due status is worked out from: its schedule, its Reminder lead time in days, the dates the user
 * has marked paid ("YYYY-MM-DD"), whether it has Autopay, and the date its dates can be Overdue from (`trackedSince`:
 * when it was created or Autopay was last turned off). A mark on a date it doesn't fall on is never used.
 */
export type StatusedDueDate = DueDateSchedule & {
  reminderDays: number;
  paidDates: readonly string[];
  autopay: boolean;
  trackedSince: string;
};

/**
 * The Due status of one of a Due Date's dates on `today`: none once it's marked paid, or for a date it doesn't fall
 * on; Overdue once it has passed, unless it has Autopay or the date is before `trackedSince`; otherwise Due Soon from
 * its Reminder lead time before the date up to and including the date itself, and none outside that.
 */
export function dueDateOccurrenceStatus(
  dueDate: StatusedDueDate,
  occurrence: string,
  today: string,
): DueSoonOrOverdue | null {
  if (dueDate.paidDates.includes(occurrence)) return null;
  if (dueDateOccurrences(dueDate, occurrence, occurrence).length === 0) return null;
  const daysLeft = daysBetween(today, occurrence);
  if (daysLeft < 0) return !dueDate.autopay && occurrence >= dueDate.trackedSince ? "overdue" : null;
  return daysLeft <= dueDate.reminderDays ? "due_soon" : null;
}

/**
 * A Due Date's Overdue dates on `today`, earliest first: each it falls on from `trackedSince` up to yesterday that
 * isn't marked paid. None with Autopay.
 */
export function dueDateOverdueDates(dueDate: StatusedDueDate, today: string): string[] {
  if (dueDate.autopay) return [];
  const yesterday = addDays(today, -1);
  return dueDateOccurrences(dueDate, dueDate.trackedSince, yesterday).filter((date) => !dueDate.paidDates.includes(date));
}

/** A Due Date's first date on or after `today` not marked paid, or undefined once it has none still to come. */
function nextUnpaidOccurrence(dueDate: StatusedDueDate, today: string): string | undefined {
  // Each date passed over is a paid one, so this ends.
  let from = today;
  for (;;) {
    const next = nextDueDateOccurrence(dueDate, from);
    if (next === undefined || !dueDate.paidDates.includes(next)) return next;
    from = addDays(next, 1);
  }
}

/**
 * A Due Date's Due status on `today`: Overdue while it has any Overdue date (see `dueDateOverdueDates`); otherwise by
 * its next date not marked paid, none once it has no such date still to come.
 */
export function dueDateStatus(dueDate: StatusedDueDate, today: string): DueSoonOrOverdue | null {
  if (dueDateOverdueDates(dueDate, today).length > 0) return "overdue";
  const next = nextUnpaidOccurrence(dueDate, today);
  return next === undefined ? null : dueDateOccurrenceStatus(dueDate, next, today);
}

/** How many days before each occurrence a Due Date's Reminder is sent until the user chooses: 3. */
export const DEFAULT_DUE_DATE_REMINDER_DAYS = 3;

/** The most days before each occurrence a Due Date's Reminder can be sent. */
export const DUE_DATE_REMINDER_MAX_DAYS = 90;

/** Whether Due Date Reminders are emailed until the user chooses: they are. */
export const DEFAULT_DUE_DATE_REMINDER_EMAILS = true;

/** What a Due Date's Reminders are worked out from. */
export type RemindedDueDate = DueDateSchedule & { reminderDays: number; id: string };

/** One intended send of a Due Date's Reminder, for one of its occurrences. */
export type DueDateReminderSend = ReminderSend & { occurrence: string };

/** The delivery key of a Due Date's Reminder for one occurrence: one per occurrence, however often it's saved. */
function dueDateDeliveryKey(id: string, occurrence: string) {
  return `due-date:${id}:${occurrence}`;
}

/** The delivery key of a Due Date's Overdue Reminder for one occurrence: one per occurrence, however often it's saved. */
function dueDateOverdueDeliveryKey(id: string, occurrence: string) {
  return `due-date-overdue:${id}:${occurrence}`;
}

/**
 * The occurrence a delivery key reminds of, and whether it's the Overdue Reminder sent after it rather than the one
 * before; undefined for a key that isn't a Due Date's.
 */
export function dueDateReminderKey(deliveryKey: string): { occurrence: string; overdue: boolean } | undefined {
  const match = /^due-date(-overdue)?:[^:]+:(\d{4}-\d{2}-\d{2})$/.exec(deliveryKey);
  return match ? { occurrence: match[2]!, overdue: match[1] !== undefined } : undefined;
}

/**
 * The Reminders a Due Date sends now, one per occurrence: each its `reminderDays` before, at `sendTime` in `timeZone`.
 * They run from its first occurrence still to come (today counts) up to the first whose Reminder is yet to send, so
 * there's always one ahead; the sweep works them out again as it sends each, which adds the next. Occurrences whose
 * Reminders are `sent` (by delivery key) are passed over, and one whose time has passed is sent at `now`, as its
 * occurrence is still to come and it hasn't been reminded of.
 */
export function dueDateReminderSends(
  dueDate: RemindedDueDate,
  { now, timeZone, sendTime, sent }: { now: Date; timeZone: string; sendTime: string; sent: ReadonlySet<string> },
): DueDateReminderSend[] {
  const sends: DueDateReminderSend[] = [];
  // A window at a time, from the first date if that's later, each long enough to hold an occurrence whose Reminder
  // is yet to send however it repeats.
  const today = calendarDateIn(timeZone, now);
  let from = dueDate.date > today ? dueDate.date : today;
  for (;;) {
    const until = addDays(from, dueDate.reminderDays + 366);
    const occurrences = dueDateOccurrences(dueDate, from, until);
    if (occurrences.length === 0) return sends;
    for (const occurrence of occurrences) {
      const deliveryKey = dueDateDeliveryKey(dueDate.id, occurrence);
      if (sent.has(deliveryKey)) continue;
      const sendAt = instantIn(timeZone, addDays(occurrence, -dueDate.reminderDays), sendTime);
      sends.push({ deliveryKey, occurrence, sendAt: sendAt < now ? now : sendAt });
      if (sendAt > now) return sends;
    }
    from = addDays(until, 1);
  }
}

/**
 * The Reminder of a Due Date's occurrence, e.g. "Rent is due" with "Due Nov 1, 2026 · $1,850.00 · Wells Fargo Joint".
 * It names when, not how soon, as it may be read long after it's sent.
 */
export function dueDateReminder(
  { title, amountCents, accountName }: { title: string; amountCents: number | null; accountName: string | null },
  occurrence: string,
): ReminderText {
  const parts = [`Due ${formatCalendarDate(occurrence)}`, amountCents === null ? null : formatCents(amountCents), accountName];
  return { title: `${title} is due`, body: parts.filter((part) => part !== null).join(" · ") };
}

/** What a Due Date's Overdue Reminders are worked out from: its Reminders' and its Due status's. */
export type OverdueRemindedDueDate = RemindedDueDate & StatusedDueDate;

/**
 * The Overdue Reminders a Due Date sends now, one per date that can be Overdue (from `trackedSince` on, none with
 * Autopay): each the day after its date, at `sendTime` in `timeZone`. Dates marked paid, and those whose Overdue
 * Reminder is `sent` (by delivery key), are passed over. They run up to the first whose send is yet to come, so there's
 * always one ahead; one whose time has passed is sent at `now`, as its date is Overdue and it hasn't been reminded of.
 */
export function dueDateOverdueReminderSends(
  dueDate: OverdueRemindedDueDate,
  { now, timeZone, sendTime, sent }: { now: Date; timeZone: string; sendTime: string; sent: ReadonlySet<string> },
): DueDateReminderSend[] {
  if (dueDate.autopay) return [];
  const sends: DueDateReminderSend[] = [];
  // A window at a time, from the first date if that's later, each long enough to hold a date however it repeats.
  let from = dueDate.date > dueDate.trackedSince ? dueDate.date : dueDate.trackedSince;
  for (;;) {
    const until = addDays(from, 366);
    const occurrences = dueDateOccurrences(dueDate, from, until);
    if (occurrences.length === 0) return sends;
    for (const occurrence of occurrences) {
      const deliveryKey = dueDateOverdueDeliveryKey(dueDate.id, occurrence);
      if (dueDate.paidDates.includes(occurrence) || sent.has(deliveryKey)) continue;
      const sendAt = instantIn(timeZone, addDays(occurrence, 1), sendTime);
      sends.push({ deliveryKey, occurrence, sendAt: sendAt < now ? now : sendAt });
      if (sendAt > now) return sends;
    }
    from = addDays(until, 1);
  }
}

/**
 * The Overdue Reminder of a Due Date's date, e.g. "Rent is overdue" with "Due Nov 1, 2026 · $1,850.00 · Wells Fargo
 * Joint". It names the date, not how long ago it was, as it may be read long after it's sent.
 */
export function dueDateOverdueReminder(
  dueDate: { title: string; amountCents: number | null; accountName: string | null },
  occurrence: string,
): ReminderText {
  return { ...dueDateReminder(dueDate, occurrence), title: `${dueDate.title} is overdue` };
}

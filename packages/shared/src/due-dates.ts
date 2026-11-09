// Finance Due Dates: when each falls due, when its Reminders are sent, and what they say.

import { instantIn } from "./appointment-ics";
import type { ReminderSend, ReminderText } from "./appointment-reminders";
import { addDays, calendarDateIn, daysBetween, formatCalendarDate } from "./calendar-date";
import type { DueSoonOrOverdue } from "./due-status";
import { addMonthsToDate } from "./maintenance";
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
export type TrackedDueDate = DueDateSchedule & {
  reminderDays: number;
  paidDates: readonly string[];
  autopay: boolean;
  trackedSince: string;
};

/** Whether the user marked `date` of a Due Date paid. */
export function isDueDatePaid(dueDate: Pick<TrackedDueDate, "paidDates">, date: string): boolean {
  return dueDate.paidDates.includes(date);
}

/**
 * The Due status of one of a Due Date's dates on `today`: none once it's marked paid, or for a date it doesn't fall
 * on; Overdue once it has passed, unless it has Autopay or the date is before `trackedSince`; otherwise Due Soon from
 * its Reminder lead time before the date up to and including the date itself, and none outside that.
 */
export function dueDateOccurrenceStatus(
  dueDate: TrackedDueDate,
  occurrence: string,
  today: string,
): DueSoonOrOverdue | null {
  if (isDueDatePaid(dueDate, occurrence)) return null;
  if (dueDateOccurrences(dueDate, occurrence, occurrence).length === 0) return null;
  const daysLeft = daysBetween(today, occurrence);
  if (daysLeft < 0) return !dueDate.autopay && occurrence >= dueDate.trackedSince ? "overdue" : null;
  return daysLeft <= dueDate.reminderDays ? "due_soon" : null;
}

/**
 * A Due Date's Overdue dates on `today`, earliest first: each it falls on from `trackedSince` up to yesterday that
 * isn't marked paid. None with Autopay.
 */
export function dueDateOverdueDates(dueDate: TrackedDueDate, today: string): string[] {
  if (dueDate.autopay) return [];
  const yesterday = addDays(today, -1);
  return dueDateOccurrences(dueDate, dueDate.trackedSince, yesterday).filter((date) => !isDueDatePaid(dueDate, date));
}

/**
 * A Due Date's dates from `today` on up to and including its first not marked paid, earliest first, so those before
 * that one are paid early; all of them, each paid, once it has no unpaid one still to come.
 */
function datesToNextUnpaid(dueDate: TrackedDueDate, today: string): string[] {
  // Each date passed over is a paid one, so this ends.
  const dates: string[] = [];
  let from = today;
  for (;;) {
    const next = nextDueDateOccurrence(dueDate, from);
    if (next === undefined) return dates;
    dates.push(next);
    if (!isDueDatePaid(dueDate, next)) return dates;
    from = addDays(next, 1);
  }
}

/** A Due Date's first date on or after `today` not marked paid, or undefined once it has none still to come. */
function nextUnpaidOccurrence(dueDate: TrackedDueDate, today: string): string | undefined {
  const last = datesToNextUnpaid(dueDate, today).at(-1);
  return last === undefined || isDueDatePaid(dueDate, last) ? undefined : last;
}

/**
 * The dates of a Due Date the user is shown on `today` to mark paid or undo, earliest first: each Overdue date, its
 * latest date passed (so one paid can be undone, and one that can't be Overdue still marked paid), and each from today
 * up to and including its next date not marked paid (so those paid early can be undone).
 */
export function dueDateShownDates(dueDate: TrackedDueDate, today: string): string[] {
  // A repeat falls due within a year of any day after its first date.
  const latestFrom = dueDate.repeat === null ? dueDate.date : addDays(today, -366);
  const latestPassed = dueDateOccurrences(dueDate, latestFrom, addDays(today, -1)).slice(-1);
  const shown = new Set([...dueDateOverdueDates(dueDate, today), ...latestPassed, ...datesToNextUnpaid(dueDate, today)]);
  return [...shown].sort();
}

/**
 * A Due Date's Due status on `today`: Overdue while it has any Overdue date (see `dueDateOverdueDates`); otherwise by
 * its next date not marked paid, none once it has no such date still to come.
 */
export function dueDateStatus(dueDate: TrackedDueDate, today: string): DueSoonOrOverdue | null {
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
export type RemindedDueDate = DueDateSchedule & { id: string; reminderDays: number; autopay: boolean };

/**
 * Whether a Due Date's Reminder its lead time before each date falls on the date itself, where its Autopay Reminder
 * already goes (see `dueDateAutopayReminderSends`): then only that one is sent.
 */
export function sendsOnlyOnTheDay(dueDate: Pick<RemindedDueDate, "reminderDays" | "autopay">): boolean {
  return dueDate.autopay && dueDate.reminderDays === 0;
}

/** One intended send of a Due Date's Reminder, for one of its occurrences. */
export type DueDateReminderSend = ReminderSend & { occurrence: string };

/**
 * What a Due Date's sends are worked out at: `now`, the user's `timeZone` and `sendTime`, the keys already `sent`, and
 * `dueAfter`, for someone who only gets sends due after it (when a Partner joined): one due by then is left out, even
 * one that would otherwise be caught up on at `now`.
 */
export type DueDateReminderSendOptions = {
  now: Date;
  timeZone: string;
  sendTime: string;
  sent: ReadonlySet<string>;
  dueAfter?: Date;
};

/**
 * One send per date of a Due Date from `from` on (from its first date if that's later), each `daysAfter` its date
 * (negative for before) at `sendTime` in `timeZone`, keyed by `deliveryKey`. Dates `skip` passes over, and those
 * whose send is `sent`, get none. They run up to the first whose send is yet to come, so there's always one ahead; one
 * whose time has passed is sent at `now`.
 */
function sendsFrom(
  dueDate: DueDateSchedule,
  from: string,
  { now, timeZone, sendTime, sent, dueAfter }: DueDateReminderSendOptions,
  {
    daysAfter,
    deliveryKey,
    skip,
  }: { daysAfter: number; deliveryKey: (occurrence: string) => string; skip?: (occurrence: string) => boolean },
): DueDateReminderSend[] {
  const sends: DueDateReminderSend[] = [];
  // A window at a time, each long enough to hold a date however it repeats.
  let start = dueDate.date > from ? dueDate.date : from;
  for (;;) {
    const until = addDays(start, 366);
    const occurrences = dueDateOccurrences(dueDate, start, until);
    if (occurrences.length === 0) return sends;
    for (const occurrence of occurrences) {
      const key = deliveryKey(occurrence);
      if (skip?.(occurrence) || sent.has(key)) continue;
      const sendAt = instantIn(timeZone, addDays(occurrence, daysAfter), sendTime);
      if (dueAfter && sendAt <= dueAfter) continue;
      sends.push({ deliveryKey: key, occurrence, sendAt: sendAt < now ? now : sendAt });
      if (sendAt > now) return sends;
    }
    start = addDays(until, 1);
  }
}

/**
 * The delivery key prefix of each of a Due Date's Reminders for a date: the one its lead time `before`, the `overdue`
 * one after, or the `autopay` one on the date itself.
 */
const reminderKeyPrefixes = {
  before: "due-date",
  overdue: "due-date-overdue",
  autopay: "due-date-autopay",
} as const;

/** Which of a Due Date's Reminders for a date a send is (see `reminderKeyPrefixes`). */
export type DueDateReminderKind = keyof typeof reminderKeyPrefixes;

/** The delivery key of a Due Date's Reminder of `kind` for one date: one per date, however often it's saved. */
function dueDateDeliveryKey(kind: DueDateReminderKind, id: string, occurrence: string) {
  return `${reminderKeyPrefixes[kind]}:${id}:${occurrence}`;
}

/** The date a delivery key reminds of, and which of its Reminders it is; undefined for a key that isn't a Due Date's. */
export function dueDateReminderKey(deliveryKey: string): { occurrence: string; kind: DueDateReminderKind } | undefined {
  const match = /^([^:]+):[^:]+:(\d{4}-\d{2}-\d{2})$/.exec(deliveryKey);
  const kind = (Object.keys(reminderKeyPrefixes) as DueDateReminderKind[]).find(
    (candidate) => reminderKeyPrefixes[candidate] === match?.[1],
  );
  return match && kind ? { occurrence: match[2]!, kind } : undefined;
}

/**
 * The Reminders a Due Date sends now, one per occurrence: each its `reminderDays` before, at `sendTime` in `timeZone`.
 * They run from its first occurrence still to come (today counts) up to the first whose Reminder is yet to send, so
 * there's always one ahead; the sweep works them out again as it sends each, which adds the next. Occurrences marked
 * paid, and those whose Reminders are `sent` (by delivery key), are passed over, and one whose time has passed is sent at `now`, as its
 * occurrence is still to come and it hasn't been reminded of. None with Autopay and no lead time, as its Reminder on
 * each date is sent instead (see `sendsOnlyOnTheDay`).
 */
export function dueDateReminderSends(
  dueDate: RemindedDueDate & Pick<TrackedDueDate, "paidDates">,
  options: DueDateReminderSendOptions,
): DueDateReminderSend[] {
  if (sendsOnlyOnTheDay(dueDate)) return [];
  return sendsFrom(dueDate, calendarDateIn(options.timeZone, options.now), options, {
    daysAfter: -dueDate.reminderDays,
    deliveryKey: (occurrence) => dueDateDeliveryKey("before", dueDate.id, occurrence),
    skip: (occurrence) => isDueDatePaid(dueDate, occurrence),
  });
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
export type TrackedRemindedDueDate = RemindedDueDate & TrackedDueDate;

/**
 * The Overdue Reminders a Due Date sends now, one per date that can be Overdue (from `trackedSince` on, none with
 * Autopay): each the day after its date, at `sendTime` in `timeZone`. Dates marked paid, and those whose Overdue
 * Reminder is `sent` (by delivery key), are passed over. They run up to the first whose send is yet to come, so there's
 * always one ahead; one whose time has passed is sent at `now`, as its date is Overdue and it hasn't been reminded of.
 */
export function dueDateOverdueReminderSends(
  dueDate: TrackedRemindedDueDate,
  options: DueDateReminderSendOptions,
): DueDateReminderSend[] {
  if (dueDate.autopay) return [];
  return sendsFrom(dueDate, dueDate.trackedSince, options, {
    daysAfter: 1,
    deliveryKey: (occurrence) => dueDateDeliveryKey("overdue", dueDate.id, occurrence),
    skip: (occurrence) => isDueDatePaid(dueDate, occurrence),
  });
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

/**
 * The Reminders an Autopay Due Date sends now, one on each of its dates from today on, at `sendTime` in `timeZone`;
 * none without Autopay. Dates marked paid, and those whose Reminder is `sent` (by delivery key), are passed over. They
 * run up to the first whose send is yet to come, so there's always one ahead; one whose time has passed today is sent at
 * `now`. None comes after a date the user never marks paid: Autopay is never Overdue.
 */
export function dueDateAutopayReminderSends(
  dueDate: TrackedRemindedDueDate,
  options: DueDateReminderSendOptions,
): DueDateReminderSend[] {
  if (!dueDate.autopay) return [];
  return sendsFrom(dueDate, calendarDateIn(options.timeZone, options.now), options, {
    daysAfter: 0,
    deliveryKey: (occurrence) => dueDateDeliveryKey("autopay", dueDate.id, occurrence),
    skip: (occurrence) => isDueDatePaid(dueDate, occurrence),
  });
}

/**
 * The Reminder on a date of an Autopay Due Date, e.g. "Rent was paid automatically today" with "Mark it paid so its
 * Transaction can be recorded · Due Nov 1, 2026 · $1,850.00 · Wells Fargo Joint". It names the date too, as it may be
 * read long after it's sent.
 */
export function dueDateAutopayReminder(
  dueDate: { title: string; amountCents: number | null; accountName: string | null },
  occurrence: string,
): ReminderText {
  const { body } = dueDateReminder(dueDate, occurrence);
  return {
    title: `${dueDate.title} was paid automatically today`,
    body: `Mark it paid so its Transaction can be recorded · ${body}`,
  };
}

import { instantIn } from "./appointment-ics";
import type { ReminderSend, ReminderText } from "./appointment-reminders";
import { addDays, calendarDateIn, daysBetween, formatCalendarDate } from "./calendar-date";
import type { DueSoonOrOverdue } from "./due-status";
import { addMonthsToDate } from "./maintenance";
import { formatCents } from "./money";

export const DUE_DATE_REPEATS = ["monthly", "yearly"] as const;

export type DueDateRepeat = (typeof DUE_DATE_REPEATS)[number];

/** `date` is the first date, "YYYY-MM-DD". */
export type DueDateSchedule = { date: string; repeat: DueDateRepeat | null };

const MONTHS_PER_REPEAT: Record<DueDateRepeat, number> = { monthly: 1, yearly: 12 };

/**
 * `from` and `until` both included, earliest first. A repeat counts each one from the first date, so one on the 31st
 * falls on a shorter month's last day and back on the 31st after (Jan 31, Feb 28, Mar 31), and one on Feb 29 falls on
 * Feb 28 in the years without one.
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

/** `today` counts. */
export function nextDueDateOccurrence(schedule: DueDateSchedule, today: string): string | undefined {
  // None comes before the first date, and a repeat occurs within a year of any day after it.
  const from = schedule.date > today ? schedule.date : today;
  return dueDateOccurrences(schedule, from, addDays(from, 366))[0];
}

/**
 * `paidDates` are "YYYY-MM-DD"; a mark on a date it doesn't fall on is never used. `trackedSince` is the date its
 * dates can be Overdue from: when it was created or Autopay was last turned off.
 */
export type TrackedDueDate = DueDateSchedule & {
  reminderDays: number;
  paidDates: readonly string[];
  autopay: boolean;
  trackedSince: string;
};

export function isDueDatePaid(dueDate: Pick<TrackedDueDate, "paidDates">, date: string): boolean {
  return dueDate.paidDates.includes(date);
}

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

/** Earliest first. */
export function dueDateOverdueDates(dueDate: TrackedDueDate, today: string): string[] {
  if (dueDate.autopay) return [];
  const yesterday = addDays(today, -1);
  return dueDateOccurrences(dueDate, dueDate.trackedSince, yesterday).filter((date) => !isDueDatePaid(dueDate, date));
}

/**
 * Earliest first, up to and including the first not marked paid, so those before it are paid early; all of them, each
 * paid, once there's no unpaid one still to come.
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
  const shown = new Set([
    ...dueDateOverdueDates(dueDate, today),
    ...latestPassed,
    ...datesToNextUnpaid(dueDate, today),
  ]);
  return [...shown].sort();
}

export function dueDateStatus(dueDate: TrackedDueDate, today: string): DueSoonOrOverdue | null {
  if (dueDateOverdueDates(dueDate, today).length > 0) return "overdue";
  const next = nextUnpaidOccurrence(dueDate, today);
  return next === undefined ? null : dueDateOccurrenceStatus(dueDate, next, today);
}

export const DEFAULT_DUE_DATE_REMINDER_DAYS = 3;

export const DUE_DATE_REMINDER_MAX_DAYS = 90;

export const DEFAULT_DUE_DATE_REMINDER_EMAILS = true;

export type RemindedDueDate = DueDateSchedule & { id: string; reminderDays: number; autopay: boolean };

/**
 * With no lead time, a Reminder falls on the date itself, where the Autopay Reminder already goes (see
 * `dueDateAutopayReminderSends`): then only that one is sent.
 */
export function sendsOnlyOnTheDay(dueDate: Pick<RemindedDueDate, "reminderDays" | "autopay">): boolean {
  return dueDate.autopay && dueDate.reminderDays === 0;
}

export type DueDateReminderSend = ReminderSend & { occurrence: string };

/**
 * `dueAfter` is for someone who only gets sends due after it (when a Partner joined): one due by then is left out,
 * even one that would otherwise be caught up on at `now`.
 */
export type DueDateReminderSendOptions = {
  now: Date;
  timeZone: string;
  sendTime: string;
  sent: ReadonlySet<string>;
  dueAfter?: Date;
};

/**
 * `daysAfter` is negative for before. The sends run up to the first yet to come, so there's always one ahead; one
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

/** `before` is sent its lead time before a date, `overdue` the day after, and `autopay` on the date itself. */
const reminderKeyPrefixes = {
  before: "due-date",
  overdue: "due-date-overdue",
  autopay: "due-date-autopay",
} as const;

export type DueDateReminderKind = keyof typeof reminderKeyPrefixes;

/** One per date, however often the Due Date is saved. */
function dueDateDeliveryKey(kind: DueDateReminderKind, id: string, occurrence: string) {
  return `${reminderKeyPrefixes[kind]}:${id}:${occurrence}`;
}

export function dueDateReminderKey(deliveryKey: string): { occurrence: string; kind: DueDateReminderKind } | undefined {
  const match = /^([^:]+):[^:]+:(\d{4}-\d{2}-\d{2})$/.exec(deliveryKey);
  const kind = (Object.keys(reminderKeyPrefixes) as DueDateReminderKind[]).find(
    (candidate) => reminderKeyPrefixes[candidate] === match?.[1],
  );
  return match && kind ? { occurrence: match[2]!, kind } : undefined;
}

/**
 * There's always one ahead: the sweep works them out again as it sends each, which adds the next. One whose time has
 * passed is sent at `now`, as its occurrence is still to come and it hasn't been reminded of. None with Autopay and no
 * lead time, as its Reminder on each date is sent instead (see `sendsOnlyOnTheDay`).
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
 * E.g. "Rent is due" with "Due Nov 1, 2026 · $1,850.00 · Wells Fargo Joint". It names when, not how soon, as it may be
 * read long after it's sent.
 */
export function dueDateReminder(
  { title, amountCents, accountName }: { title: string; amountCents: number | null; accountName: string | null },
  occurrence: string,
): ReminderText {
  const parts = [
    `Due ${formatCalendarDate(occurrence)}`,
    amountCents === null ? null : formatCents(amountCents),
    accountName,
  ];
  return { title: `${title} is due`, body: parts.filter((part) => part !== null).join(" · ") };
}

export type TrackedRemindedDueDate = RemindedDueDate & TrackedDueDate;

/** One whose time has passed is sent at `now`, as its date is Overdue and it hasn't been reminded of. */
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

/** It names the date, not how long ago it was, as it may be read long after it's sent. */
export function dueDateOverdueReminder(
  dueDate: { title: string; amountCents: number | null; accountName: string | null },
  occurrence: string,
): ReminderText {
  return { ...dueDateReminder(dueDate, occurrence), title: `${dueDate.title} is overdue` };
}

/** None comes after a date the user never marks paid: Autopay is never Overdue. */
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

/** It names the date too, as it may be read long after it's sent. */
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

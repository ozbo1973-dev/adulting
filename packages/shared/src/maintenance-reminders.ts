// When a Maintenance Item's Reminders are sent, and what they say.

import { instantIn } from "./appointment-ics";
import type { ReminderSend, ReminderText } from "./appointment-reminders";
import { addDays, formatCalendarDate } from "./calendar-date";
import { nextDue, type DueSoonWindow, type MaintenanceSchedule, type NextDue } from "./maintenance";

/** When date-based Reminders are sent until the user chooses their own: 08:00 in their time zone. */
export const DEFAULT_REMINDER_SEND_TIME = "08:00";

/** Whether Maintenance Item Reminders are emailed until the user chooses: they are. */
export const DEFAULT_MAINTENANCE_REMINDER_EMAILS = true;

/** The two Reminders an item sends for each due point: on becoming Due Soon, and on becoming Overdue. */
const MAINTENANCE_REMINDER_KINDS = ["due_soon", "overdue"] as const;

export type MaintenanceReminderKind = (typeof MAINTENANCE_REMINDER_KINDS)[number];

/** What a Maintenance Item's Reminders are worked out from. */
export type RemindedMaintenanceItem = MaintenanceSchedule & { id: string };

/** One intended send of a Maintenance Item's Reminder. */
export type MaintenanceReminderSend = ReminderSend & { kind: MaintenanceReminderKind };

/**
 * The start of the delivery keys of an item's Reminders for the due point `next`: the item and the due point, so
 * completing it, or setting a new due point by hand, starts a cycle with Reminders of its own.
 */
export function maintenanceReminderCycle(id: string, next: NextDue) {
  return `maintenance:${id}:${next.date ?? "-"}:${next.mileage ?? "-"}:`;
}

/** Which of an item's Reminders a delivery key names, or undefined for a key that isn't a Maintenance Item's. */
export function maintenanceReminderKind(deliveryKey: string): MaintenanceReminderKind | undefined {
  if (!deliveryKey.startsWith("maintenance:")) return undefined;
  return MAINTENANCE_REMINDER_KINDS.find((kind) => deliveryKey.endsWith(`:${kind}`));
}

/**
 * The Reminders an item sends for its due point now: Due Soon at `sendTime` in `timeZone` on the day its window
 * opens, Overdue at that time on the day after it falls due. `mileage` is the Vehicle's latest when a reading has
 * just been entered, and null otherwise, since mileage changes an item's state only on a new reading; reaching the
 * window or passing the due mileage sends at `now`. A send whose time has passed is sent at `now`, as the item has
 * reached that state without being reminded (one already sent has the same key, so it isn't sent twice), and Due
 * Soon is left out once the item is Overdue. A date-based send due by `dueAfter` (when a Partner joined) is left out,
 * even one that would otherwise be caught up on at `now`.
 */
export function maintenanceReminderSends(
  item: RemindedMaintenanceItem,
  {
    now,
    timeZone,
    sendTime,
    window,
    mileage,
    dueAfter,
  }: { now: Date; timeZone: string; sendTime: string; window: DueSoonWindow; mileage: number | null; dueAfter?: Date },
): MaintenanceReminderSend[] {
  const next = nextDue(item);
  if (next === undefined) return [];
  const at = (date: string) => instantIn(timeZone, date, sendTime);
  let dueSoon = next.date === null ? undefined : at(addDays(next.date, -window.days));
  let overdue = next.date === null ? undefined : at(addDays(next.date, 1));
  if (mileage !== null && next.mileage !== null) {
    const milesLeft = next.mileage - mileage;
    if (milesLeft <= window.miles) dueSoon = now;
    if (milesLeft < 0) overdue = now;
  }
  const notBefore = (instant: Date | undefined) => {
    if (instant === undefined || (dueAfter && instant <= dueAfter)) return undefined;
    return instant < now ? now : instant;
  };
  dueSoon = notBefore(dueSoon);
  overdue = notBefore(overdue);
  if (dueSoon && overdue && overdue <= dueSoon) dueSoon = undefined;

  const cycle = maintenanceReminderCycle(item.id, next);
  const sendAts: Record<MaintenanceReminderKind, Date | undefined> = { due_soon: dueSoon, overdue };
  return MAINTENANCE_REMINDER_KINDS.flatMap((kind) => {
    const sendAt = sendAts[kind];
    return sendAt ? [{ kind, deliveryKey: `${cycle}${kind}`, sendAt }] : [];
  });
}

const miles = new Intl.NumberFormat("en-US");

/**
 * The Reminder of an item becoming Due Soon or Overdue, e.g. "Oil change is due soon" with "Blue Civic: due Dec 1,
 * 2026 or at 45,000 mi". It names when, not how soon, as it may be read long after it's sent.
 */
export function maintenanceReminder({
  name,
  vehicleName,
  kind,
  next,
}: {
  name: string;
  vehicleName: string;
  kind: MaintenanceReminderKind;
  next: NextDue;
}): ReminderText {
  const points = [
    next.date === null ? null : formatCalendarDate(next.date),
    next.mileage === null ? null : `at ${miles.format(next.mileage)} mi`,
  ].filter((point) => point !== null);
  const due = kind === "overdue" ? "was due" : "due";
  return {
    title: `${name} is ${kind === "overdue" ? "overdue" : "due soon"}`,
    body: `${vehicleName}: ${due} ${points.join(" or ")}`,
  };
}

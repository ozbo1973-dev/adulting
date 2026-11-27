// When an Appointment's Reminders are sent, and what they say.

import { appointmentWhen } from "./appointment-ics";
import { counted } from "./counted";

const MINUTE = 60_000;

/** When an Appointment's Reminders are sent until the user chooses their own: 1 day and 2 hours before it starts. */
export const DEFAULT_APPOINTMENT_REMINDER_MINUTES: readonly number[] = [24 * 60, 2 * 60];

/** Whether Appointment Reminders are emailed until the user chooses: they are. */
export const DEFAULT_APPOINTMENT_REMINDER_EMAILS = true;

/** The offsets the app offers to choose from, in minutes before an Appointment starts, longest first. */
export const APPOINTMENT_REMINDER_CHOICES: readonly number[] = [7 * 24 * 60, 2 * 24 * 60, 24 * 60, 2 * 60, 60, 30, 15, 0];

/** The longest an Appointment's Reminder can be sent before it starts, in minutes: 4 weeks. */
export const APPOINTMENT_REMINDER_MAX_MINUTES = 4 * 7 * 24 * 60;

/** What an Appointment's Reminders are worked out from. */
export type RemindedAppointment = {
  id: string;
  startsAt: Date;
  /** How many minutes before it starts each Reminder is sent. */
  reminderMinutes: number[];
};

/** One intended send of a Reminder: when it's due, and the key that makes it one send however often it's saved. */
export type ReminderSend = { deliveryKey: string; sendAt: Date };

/**
 * Each Reminder an Appointment sends, one per offset. The key names the Appointment, the instant it starts and the
 * offset, so saving it unchanged keys the same sends, and moving it keys new ones: a Reminder sent for the old time
 * is sent again for the new. Migration 0016 writes the same keys for Appointments made before Reminders.
 */
export function appointmentReminderSends({ id, startsAt, reminderMinutes }: RemindedAppointment): ReminderSend[] {
  return reminderMinutes.map((minutes) => ({
    deliveryKey: `appointment:${id}:${startsAt.getTime()}:${minutes}`,
    sendAt: new Date(startsAt.getTime() - minutes * MINUTE),
  }));
}

/** Units an offset is named in, largest first. */
const OFFSET_UNITS = [
  { minutes: 7 * 24 * 60, name: "week" },
  { minutes: 24 * 60, name: "day" },
  { minutes: 60, name: "hour" },
  { minutes: 1, name: "minute" },
];

/** When a Reminder `minutes` before an Appointment is sent, in the largest unit that's whole, e.g. "2 hours before". */
export function reminderOffsetLabel(minutes: number) {
  if (minutes === 0) return "At the start";
  const unit = OFFSET_UNITS.find((each) => minutes % each.minutes === 0)!;
  const count = minutes / unit.minutes;
  return `${counted(count, unit.name)} before`;
}

/** What a Reminder says in the app. */
export type ReminderText = { title: string; body: string };

/**
 * The Reminder of an upcoming Appointment: its title, and when and where it is, e.g. "Wed, Oct 28, 2026, 9:30 AM at
 * Elm Street Dental". It names a time, not how soon, as it may be read long after it's sent.
 */
export function appointmentReminder(
  appointment: { title: string; date: string; time: string; timeZone: string; location: string | null },
  userTimeZone: string,
): ReminderText {
  const when = appointmentWhen(appointment, userTimeZone);
  return { title: appointment.title, body: appointment.location === null ? when : `${when} at ${appointment.location}` };
}

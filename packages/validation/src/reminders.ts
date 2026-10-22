import { APPOINTMENT_REMINDER_MAX_MINUTES } from "@adulting/shared";
import { z } from "zod";

// The contract for /api/v1/reminders, and the Reminder offsets Appointments and preferences take.

/** The most Reminders one Appointment can send. */
export const APPOINTMENT_REMINDERS_MAX = 10;

/**
 * When an Appointment's Reminders are sent, in minutes before it starts, longest first; empty for none. Each is at
 * most 4 weeks, and none is given twice.
 */
export const reminderMinutesSchema = z
  .array(
    z
      .int("Choose when to be reminded in whole minutes")
      .min(0, "Choose a reminder at or before the start")
      .max(APPOINTMENT_REMINDER_MAX_MINUTES, "Choose a reminder at most 4 weeks before"),
    "Choose when to be reminded",
  )
  .max(APPOINTMENT_REMINDERS_MAX, `Choose at most ${APPOINTMENT_REMINDERS_MAX} reminders`)
  .refine((minutes) => new Set(minutes).size === minutes.length, "Choose each reminder once")
  .transform((minutes) => [...minutes].sort((a, b) => b - a));

/** Marks a Reminder read, or unread again. */
export const reminderUpdateSchema = z.strictObject({ read: z.boolean("Say whether it's read") });

export type ReminderUpdate = z.infer<typeof reminderUpdateSchema>;

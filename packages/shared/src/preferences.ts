// What a user's preferences come to once the ones they haven't set take their defaults.
import { DEFAULT_APPOINTMENT_REMINDER_EMAILS, DEFAULT_APPOINTMENT_REMINDER_MINUTES } from "./appointment-reminders";
import { DEFAULT_DUE_DATE_REMINDER_EMAILS } from "./due-dates";
import { DEFAULT_DUE_SOON_WINDOW } from "./maintenance";
import { DEFAULT_MAINTENANCE_REMINDER_EMAILS, DEFAULT_REMINDER_SEND_TIME } from "./maintenance-reminders";

/**
 * Every preference, with the user's value or, until they set one, its default. `preferenceSchemas`
 * (@adulting/validation) must satisfy these keys, so a new preference fails to compile until it is here and
 * has its default in `withDefaults`.
 */
export type EffectivePreferences = {
  timeZone: string;
  baselinePromptDismissed: boolean;
  dueSoonDays: number;
  dueSoonMiles: number;
  appointmentReminderMinutes: readonly number[];
  appointmentReminderEmails: boolean;
  reminderSendTime: string;
  maintenanceReminderEmails: boolean;
  dueDateReminderEmails: boolean;
};

/** Saved preferences: null (or missing) for any the user hasn't set, and null when they've saved none. */
export type SavedPreferences = { [K in keyof EffectivePreferences]?: EffectivePreferences[K] | null } | null;

/**
 * `preferences` with every one the user hasn't set filled in: UTC until they save a time zone, and each
 * other preference's default until they choose.
 */
export function withDefaults(preferences: SavedPreferences): EffectivePreferences {
  return {
    timeZone: preferences?.timeZone ?? "UTC",
    baselinePromptDismissed: preferences?.baselinePromptDismissed ?? false,
    dueSoonDays: preferences?.dueSoonDays ?? DEFAULT_DUE_SOON_WINDOW.days,
    dueSoonMiles: preferences?.dueSoonMiles ?? DEFAULT_DUE_SOON_WINDOW.miles,
    appointmentReminderMinutes: preferences?.appointmentReminderMinutes ?? DEFAULT_APPOINTMENT_REMINDER_MINUTES,
    appointmentReminderEmails: preferences?.appointmentReminderEmails ?? DEFAULT_APPOINTMENT_REMINDER_EMAILS,
    reminderSendTime: preferences?.reminderSendTime ?? DEFAULT_REMINDER_SEND_TIME,
    maintenanceReminderEmails: preferences?.maintenanceReminderEmails ?? DEFAULT_MAINTENANCE_REMINDER_EMAILS,
    dueDateReminderEmails: preferences?.dueDateReminderEmails ?? DEFAULT_DUE_DATE_REMINDER_EMAILS,
  };
}

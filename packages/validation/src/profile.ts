import type { EffectivePreferences } from "@adulting/shared";
import { z } from "zod";
import { reminderMinutesSchema } from "./reminders";

// The contract for /api/v1/me and /api/v1/preferences, shared by the API and the web app.

export const NAME_MAX_LENGTH = 100;

export const nameSchema = z
  .string()
  .trim()
  .min(1, "Enter your name")
  .max(NAME_MAX_LENGTH, `Use at most ${NAME_MAX_LENGTH} characters`);

/** Fields of the signed-in user's profile that they can change; email changes are not offered yet. */
export const profileUpdateSchema = z.strictObject({ name: nameSchema });

export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;

/** Canonical IANA name for a time zone Intl knows, or undefined. Accepts any casing ("america/denver"). */
function canonicalTimeZone(value: string) {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

const timeZoneSchema = z.string().transform((value, ctx) => {
  const canonical = canonicalTimeZone(value);
  if (canonical === undefined) {
    ctx.addIssue({ code: "custom", message: "Choose a valid time zone" });
    return z.NEVER;
  }
  return canonical;
});

/**
 * Each preference and the values it takes. A new preference is a new key here, a new column on
 * `user_preferences`, and a new key on `EffectivePreferences` with its default in `withDefaults`
 * (@adulting/shared); the `satisfies` below fails to compile until the two lists match.
 */
const preferenceSchemas = {
  timeZone: timeZoneSchema,
  /** Whether the user dismissed Year Totals' prompt to add a Baseline. */
  baselinePromptDismissed: z.boolean(),
  /** How many days before its due date a Maintenance Item is Due Soon; DEFAULT_DUE_SOON_WINDOW's until set. */
  dueSoonDays: z.int("Enter the due-soon days in whole days").min(1, "Enter at least 1 day").max(365, "Enter at most 365 days"),
  /** How many miles before its due mileage a Maintenance Item is Due Soon; DEFAULT_DUE_SOON_WINDOW's until set. */
  dueSoonMiles: z
    .int("Enter the due-soon miles in whole miles")
    .min(1, "Enter at least 1 mile")
    .max(10_000, "Enter at most 10,000 miles"),
  /** When a new Appointment's Reminders are sent, in minutes before it starts; DEFAULT_APPOINTMENT_REMINDER_MINUTES until set. */
  appointmentReminderMinutes: reminderMinutesSchema,
  /** Whether Appointment Reminders are emailed as well as shown in the app; DEFAULT_APPOINTMENT_REMINDER_EMAILS until set. */
  appointmentReminderEmails: z.boolean(),
  /** When date-based Reminders are sent, "HH:MM" in the user's time zone; DEFAULT_REMINDER_SEND_TIME until set. */
  reminderSendTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time, e.g. 08:00"),
  /** Whether Maintenance Item Reminders are emailed as well as shown in the app; DEFAULT_MAINTENANCE_REMINDER_EMAILS until set. */
  maintenanceReminderEmails: z.boolean(),
  /** Whether Due Date Reminders are emailed as well as shown in the app; DEFAULT_DUE_DATE_REMINDER_EMAILS until set. */
  dueDateReminderEmails: z.boolean(),
} satisfies { [K in keyof EffectivePreferences]: z.ZodType<EffectivePreferences[K]> };

/**
 * Every preference, as the API returns it. Null means the user hasn't set it; the time zone is set from
 * the browser's on the user's first visit.
 */
export type Preferences = { [K in keyof typeof preferenceSchemas]: z.output<(typeof preferenceSchemas)[K]> | null };

/** A partial update: only the preferences sent change. A preference can be changed but not unset. */
export const preferencesUpdateSchema = z.strictObject(preferenceSchemas).partial();

export type PreferencesUpdate = z.infer<typeof preferencesUpdateSchema>;

import { z } from "zod";

// The contract for /api/v1/calendars, shared by the API and the web app.

/** The providers a calendar can be connected on, by Better Auth provider id. */
export type CalendarProviderId = "google" | "microsoft";

/** What "Connect Google Calendar" asks Google for, on top of sign-in's: list calendars, and write events to owned ones. */
export const GOOGLE_CALENDAR_SCOPES = [
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/calendar.events.owned",
] as const;

/**
 * What "Connect Outlook calendar" asks Microsoft for, on top of sign-in's: read and write the user's calendars and
 * their events, and keep doing so while they're away.
 */
export const OUTLOOK_CALENDAR_SCOPES = ["Calendars.ReadWrite", "offline_access"] as const;

/** Each provider's calendar scopes, as "Connect calendar" asks for them. */
export const CALENDAR_SCOPES = {
  google: GOOGLE_CALENDAR_SCOPES,
  microsoft: OUTLOOK_CALENDAR_SCOPES,
} as const satisfies Record<CalendarProviderId, readonly string[]>;

export type CalendarScope = (typeof CALENDAR_SCOPES)[CalendarProviderId][number];

/** A connected calendar: a Connected Account and one of the calendars it owns. */
export const calendarChoiceSchema = z.strictObject({
  accountId: z.string().min(1, "Choose a calendar"),
  calendarId: z.string().min(1, "Choose a calendar"),
});

export type CalendarChoice = z.infer<typeof calendarChoiceSchema>;

/** The calendar new Appointments go to. */
export const defaultCalendarSchema = calendarChoiceSchema;

export type DefaultCalendar = CalendarChoice;

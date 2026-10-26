import { z } from "zod";

// The contract for /api/v1/calendars, shared by the API and the web app.

/** What "Connect Google Calendar" asks Google for, on top of sign-in's: list calendars, and write events to owned ones. */
export const CALENDAR_SCOPES = [
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/calendar.events.owned",
] as const;

export type CalendarScope = (typeof CALENDAR_SCOPES)[number];

/** The calendar new Appointments go to: a Connected Account and one of the calendars it owns. */
export const defaultCalendarSchema = z.strictObject({
  accountId: z.string().min(1, "Choose a calendar"),
  calendarId: z.string().min(1, "Choose a calendar"),
});

export type DefaultCalendar = z.infer<typeof defaultCalendarSchema>;

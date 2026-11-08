import { boolean, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";

/**
 * A user's personal preferences, one row per user, created on first save. Each preference is its
 * own nullable column; null means the user hasn't set it and the API's default applies.
 */
export const userPreferences = pgTable("user_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  /** An IANA time zone, e.g. "America/Denver". */
  timeZone: text("time_zone"),
  /** How many minutes before it starts each of a new Appointment's Reminders is sent; empty for none. */
  appointmentReminderMinutes: integer("appointment_reminder_minutes").array(),
  /** Whether Appointment Reminders are emailed as well as shown in the app. */
  appointmentReminderEmails: boolean("appointment_reminder_emails"),
  /** When date-based Reminders (Maintenance Items by date, and Due Dates) are sent, "HH:MM" local. */
  reminderSendTime: text("reminder_send_time"),
  /** Whether Maintenance Item Reminders are emailed as well as shown in the app. */
  maintenanceReminderEmails: boolean("maintenance_reminder_emails"),
  /** Whether Due Date Reminders are emailed as well as shown in the app. */
  dueDateReminderEmails: boolean("due_date_reminder_emails"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

import { boolean, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { authAccount, user } from "./auth";

/**
 * The calendar a user's new Appointments are added to: one they own, on one of their Connected Accounts.
 * Disconnecting that account deletes the row, so no default is left pointing at a calendar Adulting can't reach.
 */
export const defaultCalendar = pgTable(
  "default_calendar",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The Connected Account (Better Auth account id) the calendar belongs to. */
    accountId: text("account_id")
      .notNull()
      .references(() => authAccount.id, { onDelete: "cascade" }),
    /** The provider's calendar id, e.g. Google's "primary" calendar's address. */
    calendarId: text("calendar_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index("default_calendar_account_id_idx").on(table.accountId)],
);

/**
 * An Appointment's event on one connected calendar, and the write that keeps it in step: each change to the
 * Appointment records the write (`op`, `state` "pending") before the provider is called, so a retry repeats it with
 * the same `event_id` rather than adding a second event.
 *
 * `appointment_id` has no foreign key: a deleted Appointment's row stays until its event is deleted. Disconnecting
 * the account deletes the rows and leaves their events in place.
 */
export const calendarEvent = pgTable(
  "calendar_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    appointmentId: uuid("appointment_id").notNull(),
    /** The Connected Account (Better Auth account id) the calendar belongs to. */
    accountId: text("account_id")
      .notNull()
      .references(() => authAccount.id, { onDelete: "cascade" }),
    /** The provider's calendar id. */
    calendarId: text("calendar_id").notNull(),
    /**
     * The idempotency key every write of the event is sent with, so repeating one adds no second event: Google's
     * client-supplied event id, or Microsoft's transactionId.
     */
    idempotencyKey: text("idempotency_key").notNull(),
    /** The provider's id for the event: null until it's added, and again once it's deleted. */
    providerEventId: text("provider_event_id"),
    /** Whether the Appointment is to be on this calendar: false once it's moved to another or taken off. */
    wanted: boolean("wanted").notNull(),
    /** The last write recorded: "upsert" puts the event in step with the Appointment, "delete" removes it. */
    op: text("op", { enum: ["upsert", "delete"] }).notNull(),
    /** "pending" until the provider has answered; "failed" to retry; "reconnect" when the account's tokens were refused. */
    state: text("state", { enum: ["pending", "done", "failed", "reconnect"] }).notNull(),
    /** Counts the writes recorded, so a provider's answer to an earlier one doesn't overwrite a later one. */
    revision: integer("revision").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("calendar_event_appointment_calendar_idx").on(table.appointmentId, table.accountId, table.calendarId),
    index("calendar_event_user_id_idx").on(table.userId),
    index("calendar_event_account_id_idx").on(table.accountId),
  ],
);

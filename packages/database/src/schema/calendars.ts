import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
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

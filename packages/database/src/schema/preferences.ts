import { boolean, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth";

/**
 * A user's account-wide preferences, one row per user, created on first save. Each preference is its
 * own nullable column; null means the user hasn't set it and the API's default applies.
 */
export const userPreferences = pgTable("user_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  /** An IANA time zone, e.g. "America/Denver". */
  timeZone: text("time_zone"),
  /** Whether the user dismissed Year Totals' prompt to add a Baseline. */
  baselinePromptDismissed: boolean("baseline_prompt_dismissed"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

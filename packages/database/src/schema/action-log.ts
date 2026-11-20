import { bigint, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

/**
 * The Action log: one row per thing an Administrator did, with who did it, what, to whom and when. Names and emails are
 * copied in, so an entry still reads the same once the Administrator, user or Household it names is gone. For that
 * reason nothing here cascades, and it has no `household_id` column: it isn't a Household's record.
 */
export const administratorAction = pgTable(
  "administrator_action",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The Administrator who did it; null once they're removed. */
    administratorId: text("administrator_id").references(() => user.id, { onDelete: "set null" }),
    administratorEmail: text("administrator_email").notNull(),
    /** What they did, as the API's `AdministratorActionKind`. */
    action: text("action").notNull(),
    /** Who or what it was done to, as shown in the log: an email, or a Household's description. */
    subject: text("subject").notNull(),
    /** The id of the user or Household it was done to, if it has one. Not a reference, since it may be deleted. */
    subjectId: text("subject_id"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    // Log order: one act can record several entries at once, so `at` ties, and ids are random.
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
  },
  (table) => [index("administrator_action_seq_idx").on(table.seq)],
);

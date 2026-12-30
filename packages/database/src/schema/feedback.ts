import { FEEDBACK_KINDS, FEEDBACK_STATUSES } from "@adulting/shared";
import { bigint, index, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { household } from "./households";

export const feedbackKind = pgEnum("feedback_kind", FEEDBACK_KINDS);
export const feedbackStatus = pgEnum("feedback_status", FEEDBACK_STATUSES);

/**
 * Kept once its sender, or their Household, is gone, so unlike a user's own records neither reference cascades: each
 * is set null instead, as the Action log's Administrator is. The Household is the sender's when they sent it, and
 * stays so if they leave it. It isn't one of the Household's records, so it isn't copied for someone leaving.
 */
export const feedback = pgTable(
  "feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    senderId: text("sender_id").references(() => user.id, { onDelete: "set null" }),
    householdId: uuid("household_id").references(() => household.id, { onDelete: "set null" }),
    kind: feedbackKind("kind").notNull(),
    message: text("message").notNull(),
    status: feedbackStatus("status").notNull().default("new"),
    /** The GitHub issue an Administrator wrote from it, if any. */
    issueUrl: text("issue_url"),
    /** The path of the page it was sent from. */
    page: text("page").notNull(),
    /** Null when the browser sent none. */
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Creation order for listing: created_at can tie (PGlite keeps only milliseconds), and ids are random.
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index("feedback_seq_idx").on(table.seq), index("feedback_sender_id_idx").on(table.senderId)],
);

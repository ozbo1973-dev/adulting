import { sql } from "drizzle-orm";
import { boolean, index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

export const HOUSEHOLD_ROLES = ["owner", "partner"] as const;
export type HouseholdRole = (typeof HOUSEHOLD_ROLES)[number];
export const householdRole = pgEnum("household_role", HOUSEHOLD_ROLES);

/**
 * The people who share one set of records, and the settings they share. Each setting is its own nullable
 * column; null means it hasn't been set and the API's default applies.
 */
export const household = pgTable("household", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Whether Year Totals' prompt to add a Baseline was dismissed. */
  baselinePromptDismissed: boolean("baseline_prompt_dismissed"),
  /** How many days before its due date a Maintenance Item is Due Soon. */
  dueSoonDays: integer("due_soon_days"),
  /** How many miles before its due mileage a Maintenance Item is Due Soon. */
  dueSoonMiles: integer("due_soon_miles"),
  /**
   * When it was started as a copy of another Household, for someone leaving that one; null for any other. The person
   * it was copied for joined it then (`householdMember.joinedAt`), as what was due before was reminded of in the original.
   */
  copiedAt: timestamp("copied_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/** Which Household a user is in, and as what. The key on `userId` is what keeps a user to exactly one. */
export const householdMember = pgTable(
  "household_member",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    role: householdRole("role").notNull(),
    /**
     * When they came into the Household: by invite, or by its being copied for them as they left another. Null for
     * whoever started it. They get only the Reminders due after it, and it stays with them whatever their role becomes.
     */
    joinedAt: timestamp("joined_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("household_member_household_id_idx").on(table.householdId),
    // A Household has at most one Owner; creating a Household and the migration give each exactly one.
    uniqueIndex("household_member_one_owner_idx").on(table.householdId).where(sql`${table.role} = 'owner'`),
  ],
);

/**
 * An invite for someone to join a Household as a Partner, sent to one email address. Only the hash of its link's
 * token is kept, so reading the table can't accept one. Its link works until it's accepted, cancelled or expires;
 * a new one for the same email can't be made while it's pending (`household_invite_pending_idx`), and an expired
 * one is cancelled by the next invite to that address.
 */
export const householdInvite = pgTable(
  "household_invite",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    /** Lower-cased, as Better Auth stores users' emails. */
    email: text("email").notNull(),
    /** The hash of the link's token. Resending replaces it, so the old link stops working. */
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("household_invite_pending_idx")
      .on(table.householdId, table.email)
      .where(sql`${table.acceptedAt} is null and ${table.cancelledAt} is null`),
  ],
);

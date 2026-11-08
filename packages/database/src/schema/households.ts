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
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("household_member_household_id_idx").on(table.householdId),
    // A Household has at most one Owner; creating a Household and the migration give each exactly one.
    uniqueIndex("household_member_one_owner_idx").on(table.householdId).where(sql`${table.role} = 'owner'`),
  ],
);

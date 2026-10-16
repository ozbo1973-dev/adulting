import { ACCOUNT_TYPES } from "@adulting/shared";
import { foreignKey, index, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

/** A user's single Budget, created the first time their finances are used. */
export const budget = pgTable("budget", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => user.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const collection = pgTable(
  "collection",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    budgetId: uuid("budget_id")
      .notNull()
      .references(() => budget.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("collection_budget_id_idx").on(table.budgetId),
    // Target of `account`'s composite foreign key.
    unique("collection_id_user_id_unique").on(table.id, table.userId),
  ],
);

export const accountType = pgEnum("account_type", ACCOUNT_TYPES);

export const account = pgTable(
  "account",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    collectionId: uuid("collection_id").notNull(),
    name: text("name").notNull(),
    type: accountType("type").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("account_collection_id_idx").on(table.collectionId),
    // An Account's Collection must be its own user's. No ON DELETE action: a Collection with Accounts
    // can't be deleted, so no Account is orphaned. Deleting the user still cascades to both.
    foreignKey({
      name: "account_collection_fk",
      columns: [table.collectionId, table.userId],
      foreignColumns: [collection.id, collection.userId],
    }),
  ],
);

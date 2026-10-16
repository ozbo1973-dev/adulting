import { ACCOUNT_TYPES } from "@adulting/shared";
import { bigint, date, foreignKey, index, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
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
    // Target of `balance_snapshot`'s composite foreign key.
    unique("account_id_user_id_unique").on(table.id, table.userId),
  ],
);

/** A user-entered balance for an Account as of a date; liabilities are positive amounts owed (ADR 0001). */
export const balanceSnapshot = pgTable(
  "balance_snapshot",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accountId: uuid("account_id").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    // One balance per Account per date, so "the latest snapshot on or before a date" is never a tie.
    unique("balance_snapshot_account_id_date_unique").on(table.accountId, table.date),
    // A snapshot's Account must be its own user's; deleting the Account deletes its snapshots.
    foreignKey({
      name: "balance_snapshot_account_fk",
      columns: [table.accountId, table.userId],
      foreignColumns: [account.id, account.userId],
    }).onDelete("cascade"),
  ],
);

import { ACCOUNT_TYPES, CATEGORY_TYPES } from "@adulting/shared";
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  foreignKey,
  index,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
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
    // Creation order for listing: created_at can tie (PGlite keeps only milliseconds), and ids are random.
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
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
    // Creation order for listing: created_at can tie (PGlite keeps only milliseconds), and ids are random.
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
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

export const categoryType = pgEnum("category_type", CATEGORY_TYPES);

/** A budget-level income or expense label; each Budget Month plans its own amount for it. */
export const category = pgTable(
  "category",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    budgetId: uuid("budget_id")
      .notNull()
      .references(() => budget.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: categoryType("type").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Creation order for listing: created_at can tie (PGlite keeps only milliseconds), and ids are random.
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("category_budget_id_idx").on(table.budgetId),
    // Target of `budget_month_category`'s composite foreign key.
    unique("category_id_user_id_unique").on(table.id, table.userId),
  ],
);

/** One calendar month of the Budget, named "YYYY-MM"; its plan is its own `budget_month_category` rows. */
export const budgetMonth = pgTable(
  "budget_month",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    budgetId: uuid("budget_id")
      .notNull()
      .references(() => budget.id, { onDelete: "cascade" }),
    month: text("month").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("budget_month_budget_id_month_unique").on(table.budgetId, table.month),
    check("budget_month_month_format", sql`${table.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    // Target of `budget_month_category`'s composite foreign key.
    unique("budget_month_id_user_id_unique").on(table.id, table.userId),
  ],
);

/** A Category in one Budget Month's plan, with that month's planned amount; no other month shares it. */
export const budgetMonthCategory = pgTable(
  "budget_month_category",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    budgetMonthId: uuid("budget_month_id").notNull(),
    categoryId: uuid("category_id").notNull(),
    plannedCents: bigint("planned_cents", { mode: "number" }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    primaryKey({ columns: [table.budgetMonthId, table.categoryId] }),
    index("budget_month_category_category_id_idx").on(table.categoryId),
    // The month and the Category must both be this row's user's; deleting either deletes the row.
    foreignKey({
      name: "budget_month_category_month_fk",
      columns: [table.budgetMonthId, table.userId],
      foreignColumns: [budgetMonth.id, budgetMonth.userId],
    }).onDelete("cascade"),
    foreignKey({
      name: "budget_month_category_category_fk",
      columns: [table.categoryId, table.userId],
      foreignColumns: [category.id, category.userId],
    }).onDelete("cascade"),
  ],
);

/**
 * Income received into, or an expense paid out of, a cash Account (ADR 0001); its Category says which.
 * A payment on a card or loan is an expense that may name the liability Account it paid.
 */
export const transaction = pgTable(
  "transaction",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accountId: uuid("account_id").notNull(),
    categoryId: uuid("category_id").notNull(),
    liabilityAccountId: uuid("liability_account_id"),
    date: date("date", { mode: "string" }).notNull(),
    /** Always positive: the Category's type says whether money came in or went out. */
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    description: text("description").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Creation order for listing: created_at can tie (PGlite keeps only milliseconds), and ids are random.
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("transaction_user_id_date_idx").on(table.userId, table.date),
    index("transaction_account_id_idx").on(table.accountId),
    index("transaction_category_id_idx").on(table.categoryId),
    index("transaction_liability_account_id_idx").on(table.liabilityAccountId),
    check("transaction_amount_cents_positive", sql`${table.amountCents} > 0`),
    // The Accounts and Category must all be this row's user's. No ON DELETE action: an Account or
    // Category with Transactions can't be deleted, so no recorded money goes missing. Deleting the user
    // still cascades to all of them.
    foreignKey({
      name: "transaction_account_fk",
      columns: [table.accountId, table.userId],
      foreignColumns: [account.id, account.userId],
    }),
    foreignKey({
      name: "transaction_category_fk",
      columns: [table.categoryId, table.userId],
      foreignColumns: [category.id, category.userId],
    }),
    foreignKey({
      name: "transaction_liability_account_fk",
      columns: [table.liabilityAccountId, table.userId],
      foreignColumns: [account.id, account.userId],
    }),
  ],
);

/**
 * Money moved from one of the user's cash Accounts to another of their Accounts. Never income or
 * expense, and never changes a balance: those come from Balance Snapshots only (ADR 0001).
 */
export const transfer = pgTable(
  "transfer",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    fromAccountId: uuid("from_account_id").notNull(),
    toAccountId: uuid("to_account_id").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    /** Optional; empty when the user gave none. */
    description: text("description").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Creation order for listing: created_at can tie (PGlite keeps only milliseconds), and ids are random.
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("transfer_user_id_date_idx").on(table.userId, table.date),
    index("transfer_from_account_id_idx").on(table.fromAccountId),
    index("transfer_to_account_id_idx").on(table.toAccountId),
    check("transfer_amount_cents_positive", sql`${table.amountCents} > 0`),
    check("transfer_between_two_accounts", sql`${table.fromAccountId} <> ${table.toAccountId}`),
    // Both Accounts must be this row's user's. No ON DELETE action: an Account with Transfers can't be
    // deleted, so no recorded movement goes missing. Deleting the user still cascades to all of them.
    foreignKey({
      name: "transfer_from_account_fk",
      columns: [table.fromAccountId, table.userId],
      foreignColumns: [account.id, account.userId],
    }),
    foreignKey({
      name: "transfer_to_account_fk",
      columns: [table.toAccountId, table.userId],
      foreignColumns: [account.id, account.userId],
    }),
  ],
);

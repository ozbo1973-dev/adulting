import { ACCOUNT_TYPES, CATEGORY_TYPES, DUE_DATE_REPEATS } from "@adulting/shared";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { household } from "./households";

/** A Household's single Budget, created the first time its finances are used. */
export const budget = pgTable("budget", {
  id: uuid("id").primaryKey().defaultRandom(),
  householdId: uuid("household_id")
    .notNull()
    .unique()
    .references(() => household.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const collection = pgTable(
  "collection",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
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
    unique("collection_id_household_id_unique").on(table.id, table.householdId),
  ],
);

export const accountType = pgEnum("account_type", ACCOUNT_TYPES);

export const account = pgTable(
  "account",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    collectionId: uuid("collection_id").notNull(),
    name: text("name").notNull(),
    type: accountType("type").notNull(),
    // The Account's optional Website: an http(s) address only, since it's rendered into a link.
    website: text("website"),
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
    // An Account's Collection must be its own Household's. No ON DELETE action: a Collection with Accounts
    // can't be deleted, so no Account is orphaned. Deleting the Household still cascades to both.
    foreignKey({
      name: "account_collection_fk",
      columns: [table.collectionId, table.householdId],
      foreignColumns: [collection.id, collection.householdId],
    }),
    // Target of `balance_snapshot`'s composite foreign key.
    unique("account_id_household_id_unique").on(table.id, table.householdId),
  ],
);

/**
 * One of a Household's optional Baselines (up to 3, for consecutive years): a full calendar year before its first
 * Budget Month, with budget-wide income and expense totals they entered. Its Dec 31 closing balances are Balance
 * Snapshots tagged with its id.
 */
export const baseline = pgTable(
  "baseline",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    budgetId: uuid("budget_id")
      .notNull()
      .references(() => budget.id, { onDelete: "cascade" }),
    /** "YYYY": the Baseline's calendar year. */
    year: text("year").notNull(),
    incomeCents: bigint("income_cents", { mode: "number" }).notNull(),
    expenseCents: bigint("expense_cents", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check("baseline_year_format", sql`${table.year} ~ '^[0-9]{4}$'`),
    // One Baseline per year.
    unique("baseline_household_id_year_unique").on(table.householdId, table.year),
    check("baseline_income_cents_not_negative", sql`${table.incomeCents} >= 0`),
    check("baseline_expense_cents_not_negative", sql`${table.expenseCents} >= 0`),
    // Target of `balance_snapshot`'s composite foreign key.
    unique("baseline_id_household_id_unique").on(table.id, table.householdId),
  ],
);

/** A user-entered balance for an Account as of a date; liabilities are positive amounts owed (ADR 0001). */
export const balanceSnapshot = pgTable(
  "balance_snapshot",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    accountId: uuid("account_id").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    /** Set on the Baseline's Dec 31 balances; null on every snapshot the user records as usual. */
    baselineId: uuid("baseline_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("balance_snapshot_baseline_id_idx").on(table.baselineId),
    // A Baseline balance's Baseline must be its own Household's; removing the Baseline removes its balances.
    foreignKey({
      name: "balance_snapshot_baseline_fk",
      columns: [table.baselineId, table.householdId],
      foreignColumns: [baseline.id, baseline.householdId],
    }).onDelete("cascade"),
    // One balance per Account per date, so "the latest snapshot on or before a date" is never a tie.
    unique("balance_snapshot_account_id_date_unique").on(table.accountId, table.date),
    // A snapshot's Account must be its own Household's; deleting the Account deletes its snapshots.
    foreignKey({
      name: "balance_snapshot_account_fk",
      columns: [table.accountId, table.householdId],
      foreignColumns: [account.id, account.householdId],
    }).onDelete("cascade"),
  ],
);

export const categoryType = pgEnum("category_type", CATEGORY_TYPES);

/**
 * A budget-level income or expense label; each Budget Month plans its own amount for it. An archived one
 * (`archived_at` set) keeps its plan lines and Transactions but takes no new ones (ADR 0004).
 */
export const category = pgTable(
  "category",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    budgetId: uuid("budget_id")
      .notNull()
      .references(() => budget.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: categoryType("type").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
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
    unique("category_id_household_id_unique").on(table.id, table.householdId),
  ],
);

/** One calendar month of the Budget, named "YYYY-MM"; its plan is its own `budget_month_category` rows. */
export const budgetMonth = pgTable(
  "budget_month",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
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
    unique("budget_month_id_household_id_unique").on(table.id, table.householdId),
  ],
);

/** A Category in one Budget Month's plan, with that month's planned amount; no other month shares it. */
export const budgetMonthCategory = pgTable(
  "budget_month_category",
  {
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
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
    // The month and the Category must both be this row's Household's; deleting either deletes the row.
    foreignKey({
      name: "budget_month_category_month_fk",
      columns: [table.budgetMonthId, table.householdId],
      foreignColumns: [budgetMonth.id, budgetMonth.householdId],
    }).onDelete("cascade"),
    foreignKey({
      name: "budget_month_category_category_fk",
      columns: [table.categoryId, table.householdId],
      foreignColumns: [category.id, category.householdId],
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
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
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
    index("transaction_household_id_date_idx").on(table.householdId, table.date),
    index("transaction_account_id_idx").on(table.accountId),
    index("transaction_category_id_idx").on(table.categoryId),
    index("transaction_liability_account_id_idx").on(table.liabilityAccountId),
    check("transaction_amount_cents_positive", sql`${table.amountCents} > 0`),
    // The Accounts and Category must all be this row's Household's. No ON DELETE action: an Account or
    // Category with Transactions can't be deleted, so no recorded money goes missing. Deleting the Household
    // still cascades to all of them.
    foreignKey({
      name: "transaction_account_fk",
      columns: [table.accountId, table.householdId],
      foreignColumns: [account.id, account.householdId],
    }),
    foreignKey({
      name: "transaction_category_fk",
      columns: [table.categoryId, table.householdId],
      foreignColumns: [category.id, category.householdId],
    }),
    foreignKey({
      name: "transaction_liability_account_fk",
      columns: [table.liabilityAccountId, table.householdId],
      foreignColumns: [account.id, account.householdId],
    }),
  ],
);

/**
 * Money moved from one of the Household's cash Accounts to another of its Accounts. Never income or
 * expense, and never changes a balance: those come from Balance Snapshots only (ADR 0001).
 */
export const transfer = pgTable(
  "transfer",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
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
    index("transfer_household_id_date_idx").on(table.householdId, table.date),
    index("transfer_from_account_id_idx").on(table.fromAccountId),
    index("transfer_to_account_id_idx").on(table.toAccountId),
    check("transfer_amount_cents_positive", sql`${table.amountCents} > 0`),
    check("transfer_between_two_accounts", sql`${table.fromAccountId} <> ${table.toAccountId}`),
    // Both Accounts must be this row's Household's. No ON DELETE action: an Account with Transfers can't be
    // deleted, so no recorded movement goes missing. Deleting the Household still cascades to all of them.
    foreignKey({
      name: "transfer_from_account_fk",
      columns: [table.fromAccountId, table.householdId],
      foreignColumns: [account.id, account.householdId],
    }),
    foreignKey({
      name: "transfer_to_account_fk",
      columns: [table.toAccountId, table.householdId],
      foreignColumns: [account.id, account.householdId],
    }),
  ],
);

export const dueDateRepeat = pgEnum("due_date_repeat", DUE_DATE_REPEATS);

/**
 * A finance date the user is reminded of, e.g. a bill or a tax payment: on `date`, and again each month or year when
 * it repeats. A Reminder source; marking one of its dates paid offers a Transaction, but never records one itself.
 */
export const dueDate = pgTable(
  "due_date",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    /** Its first occurrence; a repeat counts each one from this date. */
    date: date("date", { mode: "string" }).notNull(),
    /** Null when it doesn't repeat. */
    repeat: dueDateRepeat("repeat"),
    // Each null when the user hasn't given it.
    amountCents: bigint("amount_cents", { mode: "number" }),
    accountId: uuid("account_id"),
    /** An expense Category, for the Transaction offered when a date is marked paid (ADR 0005). */
    categoryId: uuid("category_id"),
    /** How many days before each occurrence its Reminder is sent. */
    reminderDays: integer("reminder_days").notNull(),
    /** Whether it's paid automatically, so it's never Overdue. */
    autopay: boolean("autopay").notNull().default(false),
    /**
     * The first date that can be Overdue: the user's today when it was created or Autopay was last turned off, and the
     * day migration 0025 ran for those created before. Always given on insert.
     */
    trackedSince: date("tracked_since", { mode: "string" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Creation order, to list Due Dates on the same day: created_at can tie, and ids are random.
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("due_date_household_id_index").on(table.householdId),
    index("due_date_account_id_index").on(table.accountId),
    check("due_date_amount_cents_positive", sql`${table.amountCents} > 0`),
    check("due_date_reminder_days_range", sql`${table.reminderDays} between 0 and 90`),
    // The Account must be the Due Date's own Household's. Deleting it keeps the Due Date and drops only the link:
    // the budget_household migration sets just account_id to null (`SET NULL (account_id)`), which Drizzle can't declare, as nulling
    // `household_id` too would fail.
    foreignKey({
      name: "due_date_account_fk",
      columns: [table.accountId, table.householdId],
      foreignColumns: [account.id, account.householdId],
    }).onDelete("set null"),
    index("due_date_category_id_index").on(table.categoryId),
    // The Category must be the Due Date's own Household's. Being set here isn't use, so it doesn't keep the Category from
    // being deleted; deleting it drops only the link, as for the Account: that migration sets just category_id to null.
    foreignKey({
      name: "due_date_category_fk",
      columns: [table.categoryId, table.householdId],
      foreignColumns: [category.id, category.householdId],
    }).onDelete("set null"),
  ],
);

/**
 * A date of a Due Date the user marked paid. It's owned through its Due Date's Household and goes when the Due Date does.
 * Marking it offers a Transaction, which once saved is linked here (ADR 0005). A mark on a date the Due Date no longer
 * falls on, after its schedule changed, is kept but never used.
 */
export const dueDatePaidDate = pgTable(
  "due_date_paid_date",
  {
    dueDateId: uuid("due_date_id")
      .notNull()
      .references(() => dueDate.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    /**
     * The Transaction recorded for this date, if one was: at most one per date, and each for one date at most. Deleting
     * it drops only the link, leaving the date paid; deleting the Due Date drops the link and keeps the Transaction.
     */
    transactionId: uuid("transaction_id")
      .unique()
      .references(() => transaction.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.dueDateId, table.date] })],
);

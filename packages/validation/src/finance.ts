import { ACCOUNT_TYPES, CATEGORY_TYPES } from "@adulting/shared";
import { z } from "zod";

// The contract for /api/v1/budget, /collections and /accounts, shared by the API and the web app.

export const FINANCE_NAME_MAX_LENGTH = 100;

function financeNameSchema(required: string) {
  return z
    .string(required)
    .trim()
    .min(1, required)
    .max(FINANCE_NAME_MAX_LENGTH, `Use at most ${FINANCE_NAME_MAX_LENGTH} characters`);
}

export const collectionInputSchema = z.strictObject({ name: financeNameSchema("Enter a collection name") });

export type CollectionInput = z.infer<typeof collectionInputSchema>;

export const accountTypeSchema = z.enum(ACCOUNT_TYPES, "Choose an account type");

export const accountCreateSchema = z.strictObject({
  name: financeNameSchema("Enter an account name"),
  type: accountTypeSchema,
  collectionId: z.uuid("Choose a collection"),
});

export type AccountCreate = z.infer<typeof accountCreateSchema>;

/** A partial update: only the fields sent change. Changing `collectionId` moves the Account. */
export const accountUpdateSchema = accountCreateSchema.partial();

export type AccountUpdate = z.infer<typeof accountUpdateSchema>;

// The contract for /api/v1/balance-snapshots.

/** The largest balance a snapshot takes, in cents: a trillion dollars, either way. */
export const BALANCE_MAX_CENTS = 100_000_000_000_000;

export const balanceSnapshotCreateSchema = z.strictObject({
  accountId: z.uuid("Choose an account"),
  date: z.iso.date("Enter a date"),
  /** Whole cents; a liability's balance is the positive amount owed. */
  amountCents: z
    .int("Enter an amount in dollars and cents")
    .min(-BALANCE_MAX_CENTS, "Enter a smaller amount")
    .max(BALANCE_MAX_CENTS, "Enter a smaller amount"),
});

export type BalanceSnapshotCreate = z.infer<typeof balanceSnapshotCreateSchema>;

/** A partial update: only the fields sent change. Changing `accountId` moves the snapshot to another Account. */
export const balanceSnapshotUpdateSchema = balanceSnapshotCreateSchema.partial();

export type BalanceSnapshotUpdate = z.infer<typeof balanceSnapshotUpdateSchema>;

// The contract for /api/v1/categories and /budget-months.

export const categoryTypeSchema = z.enum(CATEGORY_TYPES, "Choose income or expense");

export const categoryCreateSchema = z.strictObject({
  name: financeNameSchema("Enter a category name"),
  type: categoryTypeSchema,
});

export type CategoryCreate = z.infer<typeof categoryCreateSchema>;

/** A Category's type is fixed once created; only its name changes. */
export const categoryRenameSchema = categoryCreateSchema.pick({ name: true });

export type CategoryRename = z.infer<typeof categoryRenameSchema>;

/** A Budget Month is named by its calendar month, "YYYY-MM". */
export const monthSchema = z.string("Choose a month").regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a month");

export const budgetMonthCreateSchema = z.strictObject({ month: monthSchema });

export type BudgetMonthCreate = z.infer<typeof budgetMonthCreateSchema>;

/** A Category's planned amount in one Budget Month, in whole cents. */
export const plannedAmountSchema = z.strictObject({
  plannedCents: z
    .int("Enter an amount in dollars and cents")
    .min(0, "Enter a planned amount of zero or more")
    .max(BALANCE_MAX_CENTS, "Enter a smaller amount"),
});

export type PlannedAmount = z.infer<typeof plannedAmountSchema>;

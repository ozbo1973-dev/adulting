import { ACCOUNT_TYPES, BASELINE_MAX_YEARS, CATEGORY_TYPES } from "@adulting/shared";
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

const accountTypeSchema = z.enum(ACCOUNT_TYPES, "Choose an account type");

export const ACCOUNT_WEBSITE_MAX_LENGTH = 2048;

const WEBSITE_MESSAGE = "Enter a website address";

/** Starts with a scheme, like `https:` or `javascript:`, rather than a host and port like `bank.com:8443`. */
const SCHEME = /^[a-z][a-z\d+.-]*:(?!\d+(?:[/?#]|$))/i;

/** Written out in full: `https://` or `http://`, so a form like `https:bank.com` isn't kept as typed. */
const WEB_SCHEME = /^https?:\/\//i;

/**
 * An Account's optional Website. Only http(s) is kept, because it's rendered into an `href`.
 * An address without a scheme gets `https://`. Blank is the same as none, and none is null.
 */
const websiteSchema = z
  .string(WEBSITE_MESSAGE)
  .trim()
  .transform((text, ctx) => {
    if (text === "") return null;
    const address = SCHEME.test(text) ? text : `https://${text}`;
    if (address.length > ACCOUNT_WEBSITE_MAX_LENGTH || !isWebAddress(address)) {
      ctx.issues.push({ code: "custom", message: WEBSITE_MESSAGE, input: text });
      return z.NEVER;
    }
    return address;
  })
  .nullable()
  .optional();

/** An http(s) address with a host and no sign-in details, which are never kept and can disguise the host. */
function isWebAddress(address: string) {
  if (!WEB_SCHEME.test(address)) return false;
  try {
    const url = new URL(address);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      url.hostname !== "" &&
      url.username === "" &&
      url.password === ""
    );
  } catch {
    return false;
  }
}

export const accountCreateSchema = z.strictObject({
  name: financeNameSchema("Enter an account name"),
  type: accountTypeSchema,
  collectionId: z.uuid("Choose a collection"),
  website: websiteSchema,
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

const categoryTypeSchema = z.enum(CATEGORY_TYPES, "Choose income or expense");

export const categoryCreateSchema = z.strictObject({
  name: financeNameSchema("Enter a category name"),
  type: categoryTypeSchema,
});

export type CategoryCreate = z.infer<typeof categoryCreateSchema>;

/** A Category's type is fixed once created; only its name changes. */
export const categoryRenameSchema = categoryCreateSchema.pick({ name: true });

export type CategoryRename = z.infer<typeof categoryRenameSchema>;

/** A partial update: only the fields sent change. `archived` archives or restores the Category. */
export const categoryUpdateSchema = categoryRenameSchema.partial().extend({ archived: z.boolean().optional() });

export type CategoryUpdate = z.infer<typeof categoryUpdateSchema>;

/** Which Categories to list: every one, or with `archived=true` or `false`, only archived or only active ones. */
export const categoryFilterSchema = z.object({
  archived: z
    .enum(["true", "false"])
    .optional()
    .transform((archived) => (archived === undefined ? undefined : archived === "true")),
});

export type CategoryFilter = z.infer<typeof categoryFilterSchema>;

/** A Budget Month is named by its calendar month, "YYYY-MM". */
export const monthSchema = z.string("Choose a month").regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a month");

/** A Baseline is named by its calendar year, "YYYY". */
const baselineYearNameSchema = z.string("Enter a year").regex(/^[0-9]{4}$/, "Enter a year, e.g. 2025");

/**
 * The Budget Month to start. `dropBaselineYears` confirms removing the Baselines it reaches: exactly the years the
 * 409 `month_drops_baseline` named.
 */
export const budgetMonthCreateSchema = z.strictObject({
  month: monthSchema,
  dropBaselineYears: z.array(baselineYearNameSchema).optional(),
});

export type BudgetMonthCreate = z.infer<typeof budgetMonthCreateSchema>;

/** Narrows a Budget Month's actuals and summary to one Collection's Accounts; without it, the whole Budget's. */
export const budgetMonthViewSchema = z.object({ collectionId: z.uuid().optional() });

export type BudgetMonthView = z.infer<typeof budgetMonthViewSchema>;

// The contract for /api/v1/net-worth.

/** Net worth at the end of `month`, for the whole Budget or one Collection's Accounts. */
export const netWorthViewSchema = z.object({ month: monthSchema, collectionId: z.uuid().optional() });

export type NetWorthView = z.infer<typeof netWorthViewSchema>;

// The contract for /api/v1/investments.

/** Investment, Retirement and Insurance Accounts' balances on `date`. */
export const investmentsViewSchema = z.object({ date: z.iso.date("Enter a date") });

export type InvestmentsView = z.infer<typeof investmentsViewSchema>;

// The contract for /api/v1/year-totals.

/** One calendar year of the Budget, "YYYY". */
export const yearTotalsViewSchema = z.object({ year: z.string("Choose a year").regex(/^\d{4}$/, "Choose a year") });

export type YearTotalsView = z.infer<typeof yearTotalsViewSchema>;

// The contract for /api/v1/baseline.

function totalCentsSchema(required: string) {
  return z
    .int(required)
    .min(0, "Enter an amount of zero or more")
    .max(BALANCE_MAX_CENTS, "Enter a smaller amount");
}

/**
 * One Baseline year: the year, "YYYY", its budget-wide income and expense totals, and each Account's Dec 31
 * balance. An Account left out has no Baseline balance, which isn't the same as a balance of 0.
 */
export const baselineYearSchema = z.strictObject({
  year: baselineYearNameSchema,
  incomeCents: totalCentsSchema("Enter the year's income"),
  expenseCents: totalCentsSchema("Enter the year's expenses"),
  balances: z
    .array(
      z.strictObject({
        accountId: z.uuid("Choose an account"),
        amountCents: balanceSnapshotCreateSchema.shape.amountCents,
      }),
    )
    .refine(
      (balances) => new Set(balances.map((balance) => balance.accountId)).size === balances.length,
      "Enter one balance per account",
    ),
});

/** Whether `years` ("YYYY") run on from one another, each listed once, in any order. */
function consecutive(years: readonly string[]) {
  const sorted = years.map(Number).sort((a, b) => a - b);
  return sorted.every((year, index) => year === sorted[0]! + index);
}

/**
 * The Household's whole run of Baselines, saved in one go: 1 to BASELINE_MAX_YEARS consecutive years, each ending
 * before the first Budget Month's year. A year left out is removed.
 */
export const baselineInputSchema = z.strictObject({
  years: z
    .array(baselineYearSchema)
    .min(1, "Enter a Baseline year.")
    .max(BASELINE_MAX_YEARS, `Enter at most ${BASELINE_MAX_YEARS} Baseline years.`)
    .refine((years) => consecutive(years.map(({ year }) => year)), "Baseline years must be consecutive, each listed once."),
});

export type BaselineInput = z.infer<typeof baselineInputSchema>;

/** A Category's planned amount in one Budget Month, in whole cents. */
export const plannedAmountSchema = z.strictObject({
  plannedCents: z
    .int("Enter an amount in dollars and cents")
    .min(0, "Enter a planned amount of zero or more")
    .max(BALANCE_MAX_CENTS, "Enter a smaller amount"),
});

export type PlannedAmount = z.infer<typeof plannedAmountSchema>;

// The contract for /api/v1/transactions.

export const TRANSACTION_DESCRIPTION_MAX_LENGTH = 200;

export const transactionCreateSchema = z.strictObject({
  date: z.iso.date("Enter a date"),
  /** Whole cents, always positive: the Category's type says whether it's income or an expense. */
  amountCents: z
    .int("Enter an amount in dollars and cents")
    .min(1, "Enter an amount more than zero")
    .max(BALANCE_MAX_CENTS, "Enter a smaller amount"),
  description: z
    .string("Enter a description")
    .trim()
    .min(1, "Enter a description")
    .max(TRANSACTION_DESCRIPTION_MAX_LENGTH, `Use at most ${TRANSACTION_DESCRIPTION_MAX_LENGTH} characters`),
  categoryId: z.uuid("Choose a category"),
  /** The cash Account the money came into or went out of. */
  accountId: z.uuid("Choose an account"),
  /** For a payment on a card or loan: the liability Account it paid. */
  liabilityAccountId: z.uuid("Choose a card or loan").nullable().optional(),
});

export type TransactionCreate = z.infer<typeof transactionCreateSchema>;

/** A partial update: only the fields sent change. A `liabilityAccountId` of null unlinks the payment. */
export const transactionUpdateSchema = transactionCreateSchema.partial();

export type TransactionUpdate = z.infer<typeof transactionUpdateSchema>;

/** Narrows the list of Transactions; every filter given must match. `q` searches descriptions. */
export const transactionFilterSchema = z.object({
  month: monthSchema.optional(),
  categoryId: z.uuid().optional(),
  accountId: z.uuid().optional(),
  collectionId: z.uuid().optional(),
  q: z.string().trim().max(TRANSACTION_DESCRIPTION_MAX_LENGTH).optional(),
});

export type TransactionFilter = z.infer<typeof transactionFilterSchema>;

// The contract for /api/v1/transfers.

export const transferCreateSchema = z.strictObject({
  date: z.iso.date("Enter a date"),
  /** Whole cents, always positive. */
  amountCents: z
    .int("Enter an amount in dollars and cents")
    .min(1, "Enter an amount more than zero")
    .max(BALANCE_MAX_CENTS, "Enter a smaller amount"),
  /** Optional; left out or blank, the Transfer has none. */
  description: z
    .string("Enter a description")
    .trim()
    .max(TRANSACTION_DESCRIPTION_MAX_LENGTH, `Use at most ${TRANSACTION_DESCRIPTION_MAX_LENGTH} characters`)
    .optional(),
  /** The cash Account the money left. */
  fromAccountId: z.uuid("Choose the account it came from"),
  /** Any other Account of the user's: the money went here. */
  toAccountId: z.uuid("Choose the account it went to"),
});

export type TransferCreate = z.infer<typeof transferCreateSchema>;

/** A partial update: only the fields sent change. */
export const transferUpdateSchema = transferCreateSchema.partial();

export type TransferUpdate = z.infer<typeof transferUpdateSchema>;

/** Narrows the list of Transfers; every filter given must match. An Account or Collection matches either end. */
export const transferFilterSchema = z.object({
  month: monthSchema.optional(),
  accountId: z.uuid().optional(),
  collectionId: z.uuid().optional(),
  q: z.string().trim().max(TRANSACTION_DESCRIPTION_MAX_LENGTH).optional(),
});

export type TransferFilter = z.infer<typeof transferFilterSchema>;

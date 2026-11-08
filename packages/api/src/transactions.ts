import { schema, type Database } from "@adulting/database";
import { accountKind, isCashAccount, type ActualLine } from "@adulting/shared";
import type { BudgetMonthView, TransactionCreate, TransactionFilter, TransactionUpdate } from "@adulting/validation";
import { and, desc, eq, gte, ilike, inArray, lt, sql, sum } from "drizzle-orm";
import type { BudgetFailure } from "./budget";
import { containing, monthRange } from "./list-filters";
import type { Writer } from "./writer";

/**
 * Income received into, or an expense paid out of, a cash Account, on a calendar date ("YYYY-MM-DD").
 * The amount is positive cents; the Category's type says which way the money went.
 */
export type Transaction = {
  id: string;
  date: string;
  amountCents: number;
  description: string;
  categoryId: string;
  accountId: string;
  /** For a card or loan payment, the liability Account it paid. */
  liabilityAccountId: string | null;
};

const transactionColumns = {
  id: schema.transaction.id,
  date: schema.transaction.date,
  amountCents: schema.transaction.amountCents,
  description: schema.transaction.description,
  categoryId: schema.transaction.categoryId,
  accountId: schema.transaction.accountId,
  liabilityAccountId: schema.transaction.liabilityAccountId,
};

function ownTransaction(householdId: string, id: string) {
  return and(eq(schema.transaction.id, id), eq(schema.transaction.householdId, householdId));
}

/** The Household's Transactions matching every filter given, newest first and, within a day, last added first. */
export function listTransactions(db: Database, householdId: string, filter: TransactionFilter = {}): Promise<Transaction[]> {
  const { month, categoryId, accountId, collectionId, q } = filter;
  const range = month === undefined ? undefined : monthRange(month);
  return db
    .select(transactionColumns)
    .from(schema.transaction)
    .where(
      and(
        eq(schema.transaction.householdId, householdId),
        range && gte(schema.transaction.date, range.from),
        range && lt(schema.transaction.date, range.until),
        categoryId === undefined ? undefined : eq(schema.transaction.categoryId, categoryId),
        accountId === undefined ? undefined : eq(schema.transaction.accountId, accountId),
        // A Transaction's Collection is its Account's.
        collectionId === undefined
          ? undefined
          : inArray(schema.transaction.accountId, collectionAccountIds(db, householdId, collectionId)),
        q ? ilike(schema.transaction.description, containing(q)) : undefined,
      ),
    )
    .orderBy(desc(schema.transaction.date), desc(schema.transaction.seq));
}

/** The ids of the Household's Accounts in one of their Collections, as a subquery. */
function collectionAccountIds(db: Database, householdId: string, collectionId: string) {
  return db
    .select({ id: schema.account.id })
    .from(schema.account)
    .where(and(eq(schema.account.collectionId, collectionId), eq(schema.account.householdId, householdId)));
}

/**
 * What each Category's Transactions in `month` add up to, in cents; Categories with none are left out.
 * Given a `collectionId`, only that Collection's Transactions count.
 */
export function actualsForMonth(db: Database, householdId: string, month: string, view: BudgetMonthView = {}): Promise<ActualLine[]> {
  return actualsBetween(db, householdId, monthRange(month), view);
}

/**
 * What each Category's Transactions dated from `from` until (not on) `until` add up to, in cents;
 * Categories with none are left out. Given a `collectionId`, only that Collection's Transactions count.
 */
export function actualsBetween(
  db: Database,
  householdId: string,
  { from, until }: { from: string; until: string },
  { collectionId }: BudgetMonthView = {},
): Promise<ActualLine[]> {
  return db
    .select({ categoryId: schema.transaction.categoryId, actualCents: sum(schema.transaction.amountCents).mapWith(Number) })
    .from(schema.transaction)
    .where(
      and(
        eq(schema.transaction.householdId, householdId),
        gte(schema.transaction.date, from),
        lt(schema.transaction.date, until),
        collectionId === undefined
          ? undefined
          : inArray(schema.transaction.accountId, collectionAccountIds(db, householdId, collectionId)),
      ),
    )
    .groupBy(schema.transaction.categoryId);
}

/** How many of the Household's Transactions are in, or paid, the Account `accountId`. */
export async function transactionsUsingAccount(db: Database, householdId: string, accountId: string) {
  const [row] = await db
    .select({
      inAccount: sql<number>`count(*) filter (where ${schema.transaction.accountId} = ${accountId})`.mapWith(Number),
      paying: sql<number>`count(*) filter (where ${schema.transaction.liabilityAccountId} = ${accountId})`.mapWith(Number),
    })
    .from(schema.transaction)
    .where(eq(schema.transaction.householdId, householdId));
  return row ?? { inAccount: 0, paying: 0 };
}

/**
 * Why a Transaction with these Accounts and Category can't be recorded for the user, if it can't. An archived
 * Category takes no new Transactions, but a Transaction already in it (its `currentCategoryId`) can stay there.
 */
async function refusal(
  db: Writer,
  householdId: string,
  { accountId, categoryId, liabilityAccountId }: Pick<Transaction, "accountId" | "categoryId" | "liabilityAccountId">,
  currentCategoryId?: string,
): Promise<BudgetFailure | undefined> {
  const accountIds = liabilityAccountId === null ? [accountId] : [accountId, liabilityAccountId];
  const accounts = await db
    .select({ id: schema.account.id, type: schema.account.type })
    .from(schema.account)
    .where(and(inArray(schema.account.id, accountIds), eq(schema.account.householdId, householdId)));
  const typeOf = (id: string) => accounts.find((account) => account.id === id)?.type;
  const [category] = await db
    .select({ type: schema.category.type, archivedAt: schema.category.archivedAt })
    .from(schema.category)
    .where(and(eq(schema.category.id, categoryId), eq(schema.category.householdId, householdId)));

  const accountType = typeOf(accountId);
  if (!accountType) return { error: "account_not_found" };
  if (!category) return { error: "category_not_found" };
  if (category.archivedAt !== null && categoryId !== currentCategoryId) return { error: "category_archived" };
  if (!isCashAccount(accountType)) return { error: "not_cash_account" };
  if (liabilityAccountId !== null) {
    const liabilityType = typeOf(liabilityAccountId);
    if (!liabilityType) return { error: "account_not_found" };
    if (accountKind(liabilityType) !== "liability") return { error: "not_liability_account" };
    if (category.type !== "expense") return { error: "payment_not_expense" };
  }
  return undefined;
}

/** Records a Transaction in one of the Household's cash Accounts, under one of their Categories. */
export async function createTransaction(
  db: Writer,
  householdId: string,
  input: TransactionCreate,
): Promise<Transaction | BudgetFailure> {
  const values = { ...input, liabilityAccountId: input.liabilityAccountId ?? null };
  const refused = await refusal(db, householdId, values);
  if (refused) return refused;
  const [row] = await db
    .insert(schema.transaction)
    .values({ householdId, ...values })
    .returning(transactionColumns);
  return row!;
}

/** Saves the changes in `update` to one of the Household's Transactions; the result must still be one that could be recorded. */
export async function updateTransaction(
  db: Database,
  householdId: string,
  id: string,
  update: TransactionUpdate,
): Promise<Transaction | BudgetFailure> {
  const [current] = await db.select(transactionColumns).from(schema.transaction).where(ownTransaction(householdId, id));
  if (!current) return { error: "not_found" };
  if (Object.keys(update).length === 0) return current;
  // Sending null unlinks a payment; leaving it out keeps the link.
  const liabilityAccountId = update.liabilityAccountId === undefined ? current.liabilityAccountId : update.liabilityAccountId;
  const changed = { ...current, ...update, liabilityAccountId };
  const refused = await refusal(db, householdId, changed, current.categoryId);
  if (refused) return refused;
  const [row] = await db
    .update(schema.transaction)
    .set(update)
    .where(ownTransaction(householdId, id))
    .returning(transactionColumns);
  return row ?? { error: "not_found" };
}

export async function deleteTransaction(db: Writer, householdId: string, id: string): Promise<{ deleted: true } | BudgetFailure> {
  const deleted = await db
    .delete(schema.transaction)
    .where(ownTransaction(householdId, id))
    .returning({ id: schema.transaction.id });
  return deleted.length > 0 ? { deleted: true } : { error: "not_found" };
}

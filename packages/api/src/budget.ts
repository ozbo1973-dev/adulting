import { schema, type Database } from "@adulting/database";
import { accountKind, isCashAccount, type AccountType } from "@adulting/shared";
import type { AccountCreate, AccountUpdate, CollectionInput } from "@adulting/validation";
import { and, asc, count, eq, notExists, type SQL } from "drizzle-orm";
import { transactionsUsingAccount } from "./transactions";
import { transfersUsingAccount } from "./transfers";

export type Account = { id: string; name: string; type: AccountType; collectionId: string };

export type Collection = { id: string; name: string; accounts: Account[] };

/** A user's Budget and its structure: Collections, oldest first, each with its Accounts, oldest first. */
export type Budget = { id: string; collections: Collection[] };

/**
 * Why a change to the Budget didn't happen. Another user's Collections, Accounts and Balance Snapshots
 * are "not found", as if they didn't exist.
 */
export type BudgetFailure =
  | { error: "not_found" }
  | { error: "collection_not_found" }
  | { error: "collection_not_empty"; accounts: number }
  | { error: "account_not_found" }
  | { error: "snapshot_date_taken" }
  | { error: "negative_amount_owed" }
  | { error: "category_not_found" }
  | { error: "month_taken" }
  | { error: "not_cash_account" }
  | { error: "not_liability_account" }
  | { error: "payment_not_expense" }
  | { error: "account_must_stay_cash" }
  | { error: "account_must_stay_liability" }
  | { error: "account_has_transactions"; transactions: number }
  | { error: "category_has_transactions"; transactions: number }
  | { error: "transfer_not_from_cash" }
  | { error: "transfer_to_same_account" }
  | { error: "account_has_transfers"; transfers: number }
  | { error: "baseline_overlaps_budget" }
  | { error: "baseline_date_taken" }
  | { error: "baseline_balance" }
  | { error: "month_in_baseline"; baselineYear: string };

export function isFailure(result: object): result is BudgetFailure {
  return "error" in result;
}

/** Runs a write that may break the unique key `constraint`, which reports as `failure`. */
export async function unlessTaken<T>(
  constraint: string,
  failure: BudgetFailure,
  write: () => Promise<T>,
): Promise<T | BudgetFailure> {
  try {
    return await write();
  } catch (error) {
    // Drizzle wraps the driver's error, which names the violated constraint.
    const cause = (error as { cause?: { constraint?: string; constraint_name?: string } }).cause;
    if (cause?.constraint === constraint || cause?.constraint_name === constraint) return failure;
    throw error;
  }
}

const collectionColumns = { id: schema.collection.id, name: schema.collection.name };

const accountColumns = {
  id: schema.account.id,
  name: schema.account.name,
  type: schema.account.type,
  collectionId: schema.account.collectionId,
};

function ownCollection(userId: string, id: string) {
  return and(eq(schema.collection.id, id), eq(schema.collection.userId, userId));
}

function ownAccount(userId: string, id: string) {
  return and(eq(schema.account.id, id), eq(schema.account.userId, userId));
}

/** The user's Budget id, creating their Budget on first use. */
export async function budgetIdFor(db: Database, userId: string): Promise<string> {
  await db.insert(schema.budget).values({ userId }).onConflictDoNothing({ target: schema.budget.userId });
  const [row] = await db.select({ id: schema.budget.id }).from(schema.budget).where(eq(schema.budget.userId, userId));
  if (!row) throw new Error("the signed-in user no longer exists");
  return row.id;
}

async function ownsCollection(db: Database, userId: string, id: string) {
  const [row] = await db.select({ id: schema.collection.id }).from(schema.collection).where(ownCollection(userId, id));
  return row !== undefined;
}

/** The user's Accounts that match `where`, oldest first. */
export function accountsWhere(db: Database, userId: string, where?: SQL) {
  return db
    .select(accountColumns)
    .from(schema.account)
    .where(and(eq(schema.account.userId, userId), where))
    .orderBy(asc(schema.account.seq));
}

export async function getBudget(db: Database, userId: string): Promise<Budget> {
  const id = await budgetIdFor(db, userId);
  const collections = await db
    .select(collectionColumns)
    .from(schema.collection)
    .where(eq(schema.collection.userId, userId))
    .orderBy(asc(schema.collection.seq));
  const accounts = await accountsWhere(db, userId);
  return {
    id,
    collections: collections.map((collection) => ({
      ...collection,
      accounts: accounts.filter((account) => account.collectionId === collection.id),
    })),
  };
}

export async function createCollection(db: Database, userId: string, input: CollectionInput): Promise<Collection> {
  const budgetId = await budgetIdFor(db, userId);
  const [row] = await db
    .insert(schema.collection)
    .values({ userId, budgetId, name: input.name })
    .returning(collectionColumns);
  return { ...row!, accounts: [] };
}

export async function renameCollection(
  db: Database,
  userId: string,
  id: string,
  input: CollectionInput,
): Promise<Collection | BudgetFailure> {
  const [row] = await db
    .update(schema.collection)
    .set({ name: input.name })
    .where(ownCollection(userId, id))
    .returning(collectionColumns);
  if (!row) return { error: "not_found" };
  return { ...row, accounts: await accountsWhere(db, userId, eq(schema.account.collectionId, id)) };
}

/**
 * Deletes one of the user's Collections, but only once it has no Accounts: they must be moved or
 * deleted first, so no Account is ever left without a Collection.
 */
export async function deleteCollection(
  db: Database,
  userId: string,
  id: string,
): Promise<{ deleted: true } | BudgetFailure> {
  const deleted = await db
    .delete(schema.collection)
    .where(
      and(
        ownCollection(userId, id),
        notExists(db.select().from(schema.account).where(eq(schema.account.collectionId, id))),
      ),
    )
    .returning({ id: schema.collection.id });
  if (deleted.length > 0) return { deleted: true };
  if (!(await ownsCollection(db, userId, id))) return { error: "not_found" };
  const [{ accounts } = { accounts: 0 }] = await db
    .select({ accounts: count() })
    .from(schema.account)
    .where(eq(schema.account.collectionId, id));
  return { error: "collection_not_empty", accounts };
}

/** Adds an Account to one of the user's Collections. */
export async function createAccount(db: Database, userId: string, input: AccountCreate): Promise<Account | BudgetFailure> {
  if (!(await ownsCollection(db, userId, input.collectionId))) return { error: "collection_not_found" };
  const [row] = await db
    .insert(schema.account)
    .values({ userId, ...input })
    .returning(accountColumns);
  return row!;
}

/**
 * Saves the changes in `update` to one of the user's Accounts; a new `collectionId` moves it. An Account
 * with Transactions or Transfers out stays cash, and one that payments are linked to stays a liability (ADR 0001).
 */
export async function updateAccount(
  db: Database,
  userId: string,
  id: string,
  update: AccountUpdate,
): Promise<Account | BudgetFailure> {
  const [current] = await accountsWhere(db, userId, eq(schema.account.id, id));
  if (!current) return { error: "not_found" };
  if (update.collectionId !== undefined && !(await ownsCollection(db, userId, update.collectionId))) {
    return { error: "collection_not_found" };
  }
  if (Object.keys(update).length === 0) return current;
  if (update.type !== undefined && accountKind(update.type) !== accountKind(current.type)) {
    const { inAccount, paying } = await transactionsUsingAccount(db, userId, id);
    const { from } = await transfersUsingAccount(db, userId, id);
    if (inAccount + from > 0 && !isCashAccount(update.type)) return { error: "account_must_stay_cash" };
    if (paying > 0 && accountKind(update.type) !== "liability") return { error: "account_must_stay_liability" };
  }
  const [row] = await db.update(schema.account).set(update).where(ownAccount(userId, id)).returning(accountColumns);
  return row ?? { error: "not_found" };
}

/** Deletes one of the user's Accounts, but only once no Transaction is in it or paid it, and no Transfer left or reached it. */
export async function deleteAccount(db: Database, userId: string, id: string): Promise<{ deleted: true } | BudgetFailure> {
  const { inAccount, paying } = await transactionsUsingAccount(db, userId, id);
  if (inAccount + paying > 0) return { error: "account_has_transactions", transactions: inAccount + paying };
  const { from, to } = await transfersUsingAccount(db, userId, id);
  if (from + to > 0) return { error: "account_has_transfers", transfers: from + to };
  const deleted = await db.delete(schema.account).where(ownAccount(userId, id)).returning({ id: schema.account.id });
  return deleted.length > 0 ? { deleted: true } : { error: "not_found" };
}

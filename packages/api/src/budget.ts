import { schema, type Database } from "@adulting/database";
import { accountKind, isCashAccount, type AccountType } from "@adulting/shared";
import type { AccountCreate, AccountUpdate, CollectionInput } from "@adulting/validation";
import { and, asc, count, eq, notExists, type SQL } from "drizzle-orm";
import type { CategoryUse } from "./categories";
import { householdRowsById } from "./household-rows-by-id";
import { transactionsUsingAccount } from "./transactions";
import { transfersUsingAccount } from "./transfers";

/** An Account; `website` is an http(s) address, or null when it has none. */
export type Account = { id: string; name: string; type: AccountType; collectionId: string; website: string | null };

export type Collection = { id: string; name: string; accounts: Account[] };

/** A Household's Budget and its structure: Collections, oldest first, each with its Accounts, oldest first. */
export type Budget = { id: string; collections: Collection[] };

/**
 * Why a change to the Budget didn't happen. Another Household's Collections, Accounts and Balance Snapshots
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
  | ({ error: "category_in_use" } & CategoryUse)
  | { error: "category_archived" }
  | { error: "transfer_not_from_cash" }
  | { error: "transfer_to_same_account" }
  | { error: "account_has_transfers"; transfers: number }
  | { error: "baseline_overlaps_budget"; year: string }
  | { error: "baseline_date_taken"; year: string; accountId: string }
  | { error: "baseline_balance" }
  | { error: "month_in_baseline"; baselineYear: string };

// Shared with the other modules' failures; finance code imports them from here.
export { unlessTaken } from "./failure";

const collectionColumns = { id: schema.collection.id, name: schema.collection.name };

/** The columns of an Account, as `Account` has them. */
export const accountColumns = {
  id: schema.account.id,
  name: schema.account.name,
  type: schema.account.type,
  collectionId: schema.account.collectionId,
  website: schema.account.website,
};

function ownCollection(householdId: string, id: string) {
  return and(eq(schema.collection.id, id), eq(schema.collection.householdId, householdId));
}

function ownAccount(householdId: string, id: string) {
  return and(eq(schema.account.id, id), eq(schema.account.householdId, householdId));
}

/** The Household's Budget id, creating their Budget on first use. */
export async function budgetIdFor(db: Database, householdId: string): Promise<string> {
  await db.insert(schema.budget).values({ householdId }).onConflictDoNothing({ target: schema.budget.householdId });
  const [row] = await db.select({ id: schema.budget.id }).from(schema.budget).where(eq(schema.budget.householdId, householdId));
  if (!row) throw new Error("the Household no longer exists");
  return row.id;
}

/** The Household's Accounts that match `where`, oldest first. */
export function accountsWhere(db: Database, householdId: string, where?: SQL) {
  return db
    .select(accountColumns)
    .from(schema.account)
    .where(and(eq(schema.account.householdId, householdId), where))
    .orderBy(asc(schema.account.seq));
}

export async function getBudget(db: Database, householdId: string): Promise<Budget> {
  const id = await budgetIdFor(db, householdId);
  const collections = await db
    .select(collectionColumns)
    .from(schema.collection)
    .where(eq(schema.collection.householdId, householdId))
    .orderBy(asc(schema.collection.seq));
  const accounts = await accountsWhere(db, householdId);
  return {
    id,
    collections: collections.map((collection) => ({
      ...collection,
      accounts: accounts.filter((account) => account.collectionId === collection.id),
    })),
  };
}

export async function createCollection(db: Database, householdId: string, input: CollectionInput): Promise<Collection> {
  const budgetId = await budgetIdFor(db, householdId);
  const [row] = await db
    .insert(schema.collection)
    .values({ householdId, budgetId, name: input.name })
    .returning(collectionColumns);
  return { ...row!, accounts: [] };
}

export async function renameCollection(
  db: Database,
  householdId: string,
  id: string,
  input: CollectionInput,
): Promise<Collection | BudgetFailure> {
  const [row] = await db
    .update(schema.collection)
    .set({ name: input.name })
    .where(ownCollection(householdId, id))
    .returning(collectionColumns);
  if (!row) return { error: "not_found" };
  return { ...row, accounts: await accountsWhere(db, householdId, eq(schema.account.collectionId, id)) };
}

/**
 * Deletes one of the Household's Collections, but only once it has no Accounts: they must be moved or
 * deleted first, so no Account is ever left without a Collection.
 */
export async function deleteCollection(
  db: Database,
  householdId: string,
  id: string,
): Promise<{ deleted: true } | BudgetFailure> {
  const deleted = await db
    .delete(schema.collection)
    .where(
      and(
        ownCollection(householdId, id),
        notExists(db.select().from(schema.account).where(eq(schema.account.collectionId, id))),
      ),
    )
    .returning({ id: schema.collection.id });
  if (deleted.length > 0) return { deleted: true };
  if (!(await householdRowsById(db, householdId, schema.collection, [id])).has(id)) return { error: "not_found" };
  const [{ accounts } = { accounts: 0 }] = await db
    .select({ accounts: count() })
    .from(schema.account)
    .where(eq(schema.account.collectionId, id));
  return { error: "collection_not_empty", accounts };
}

/** Adds an Account to one of the Household's Collections. */
export async function createAccount(db: Database, householdId: string, input: AccountCreate): Promise<Account | BudgetFailure> {
  const collections = await householdRowsById(db, householdId, schema.collection, [input.collectionId]);
  if (!collections.has(input.collectionId)) return { error: "collection_not_found" };
  const [row] = await db
    .insert(schema.account)
    .values({ householdId, ...input })
    .returning(accountColumns);
  return row!;
}

/**
 * Saves the changes in `update` to one of the Household's Accounts; a new `collectionId` moves it. An Account
 * with Transactions or Transfers out stays cash, and one that payments are linked to stays a liability (ADR 0001).
 */
export async function updateAccount(
  db: Database,
  householdId: string,
  id: string,
  update: AccountUpdate,
): Promise<Account | BudgetFailure> {
  const [current] = await accountsWhere(db, householdId, eq(schema.account.id, id));
  if (!current) return { error: "not_found" };
  const collections = await householdRowsById(db, householdId, schema.collection, [update.collectionId]);
  if (update.collectionId !== undefined && !collections.has(update.collectionId)) return { error: "collection_not_found" };
  if (Object.keys(update).length === 0) return current;
  if (update.type !== undefined && accountKind(update.type) !== accountKind(current.type)) {
    const { inAccount, paying } = await transactionsUsingAccount(db, householdId, id);
    const { from } = await transfersUsingAccount(db, householdId, id);
    if (inAccount + from > 0 && !isCashAccount(update.type)) return { error: "account_must_stay_cash" };
    if (paying > 0 && accountKind(update.type) !== "liability") return { error: "account_must_stay_liability" };
  }
  const [row] = await db.update(schema.account).set(update).where(ownAccount(householdId, id)).returning(accountColumns);
  return row ?? { error: "not_found" };
}

/** Deletes one of the Household's Accounts, but only once no Transaction is in it or paid it, and no Transfer left or reached it. */
export async function deleteAccount(db: Database, householdId: string, id: string): Promise<{ deleted: true } | BudgetFailure> {
  const { inAccount, paying } = await transactionsUsingAccount(db, householdId, id);
  if (inAccount + paying > 0) return { error: "account_has_transactions", transactions: inAccount + paying };
  const { from, to } = await transfersUsingAccount(db, householdId, id);
  if (from + to > 0) return { error: "account_has_transfers", transfers: from + to };
  const deleted = await db.delete(schema.account).where(ownAccount(householdId, id)).returning({ id: schema.account.id });
  return deleted.length > 0 ? { deleted: true } : { error: "not_found" };
}

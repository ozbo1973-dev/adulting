import { schema, type Database } from "@adulting/database";
import type { AccountType } from "@adulting/shared";
import type { AccountCreate, AccountUpdate, CollectionInput } from "@adulting/validation";
import { and, asc, count, eq, notExists } from "drizzle-orm";

export type Account = { id: string; name: string; type: AccountType; collectionId: string };

export type Collection = { id: string; name: string; accounts: Account[] };

/** A user's Budget and its structure: Collections, oldest first, each with its Accounts, oldest first. */
export type Budget = { id: string; collections: Collection[] };

/** The user's Budget id, creating their Budget on first use. */
async function budgetIdFor(db: Database, userId: string): Promise<string> {
  await db.insert(schema.budget).values({ userId }).onConflictDoNothing({ target: schema.budget.userId });
  const [row] = await db.select({ id: schema.budget.id }).from(schema.budget).where(eq(schema.budget.userId, userId));
  if (!row) throw new Error("the signed-in user no longer exists");
  return row.id;
}

export async function getBudget(db: Database, userId: string): Promise<Budget> {
  const id = await budgetIdFor(db, userId);
  const collections = await db
    .select({ id: schema.collection.id, name: schema.collection.name })
    .from(schema.collection)
    .where(eq(schema.collection.userId, userId))
    .orderBy(asc(schema.collection.createdAt), asc(schema.collection.id));
  const accounts = await db
    .select(accountColumns)
    .from(schema.account)
    .where(eq(schema.account.userId, userId))
    .orderBy(asc(schema.account.createdAt), asc(schema.account.id));
  return {
    id,
    collections: collections.map((collection) => ({
      ...collection,
      accounts: accounts.filter((account) => account.collectionId === collection.id),
    })),
  };
}

const accountColumns = {
  id: schema.account.id,
  name: schema.account.name,
  type: schema.account.type,
  collectionId: schema.account.collectionId,
};

export async function createCollection(db: Database, userId: string, input: CollectionInput): Promise<Collection> {
  const budgetId = await budgetIdFor(db, userId);
  const [row] = await db
    .insert(schema.collection)
    .values({ userId, budgetId, name: input.name })
    .returning({ id: schema.collection.id, name: schema.collection.name });
  return { ...row!, accounts: [] };
}

/** Adds an Account to one of the user's Collections; null when the Collection isn't theirs. */
export async function createAccount(db: Database, userId: string, input: AccountCreate): Promise<Account | null> {
  if (!(await ownsCollection(db, userId, input.collectionId))) return null;
  const [row] = await db
    .insert(schema.account)
    .values({ userId, ...input })
    .returning(accountColumns);
  return row!;
}

async function ownsCollection(db: Database, userId: string, collectionId: string) {
  const [row] = await db
    .select({ id: schema.collection.id })
    .from(schema.collection)
    .where(and(eq(schema.collection.id, collectionId), eq(schema.collection.userId, userId)));
  return row !== undefined;
}

/** Renames one of the user's Collections; null when it isn't theirs. */
export async function renameCollection(
  db: Database,
  userId: string,
  id: string,
  input: CollectionInput,
): Promise<Collection | null> {
  const [row] = await db
    .update(schema.collection)
    .set({ name: input.name })
    .where(and(eq(schema.collection.id, id), eq(schema.collection.userId, userId)))
    .returning({ id: schema.collection.id, name: schema.collection.name });
  if (!row) return null;
  const accounts = await db
    .select(accountColumns)
    .from(schema.account)
    .where(and(eq(schema.account.collectionId, id), eq(schema.account.userId, userId)))
    .orderBy(asc(schema.account.createdAt), asc(schema.account.id));
  return { ...row, accounts };
}

export type DeleteCollectionResult =
  | { deleted: true }
  | { deleted: false; reason: "not_found" }
  | { deleted: false; reason: "not_empty"; accounts: number };

/**
 * Deletes one of the user's Collections, but only once it has no Accounts: they must be moved or
 * deleted first, so no Account is ever left without a Collection.
 */
export async function deleteCollection(db: Database, userId: string, id: string): Promise<DeleteCollectionResult> {
  const deleted = await db
    .delete(schema.collection)
    .where(
      and(
        eq(schema.collection.id, id),
        eq(schema.collection.userId, userId),
        notExists(db.select().from(schema.account).where(eq(schema.account.collectionId, id))),
      ),
    )
    .returning({ id: schema.collection.id });
  if (deleted.length > 0) return { deleted: true };
  if (!(await ownsCollection(db, userId, id))) return { deleted: false, reason: "not_found" };
  const [{ accounts } = { accounts: 0 }] = await db
    .select({ accounts: count() })
    .from(schema.account)
    .where(eq(schema.account.collectionId, id));
  return { deleted: false, reason: "not_empty", accounts };
}

/** Deletes one of the user's Accounts; false when it isn't theirs. */
export async function deleteAccount(db: Database, userId: string, id: string): Promise<boolean> {
  const deleted = await db
    .delete(schema.account)
    .where(and(eq(schema.account.id, id), eq(schema.account.userId, userId)))
    .returning({ id: schema.account.id });
  return deleted.length > 0;
}

/**
 * Saves the changes in `update` to one of the user's Accounts; a new `collectionId` moves it. Says which
 * wasn't found when the Account, or the Collection it would move to, isn't the user's.
 */
export async function updateAccount(
  db: Database,
  userId: string,
  id: string,
  update: AccountUpdate,
): Promise<Account | "not_found" | "collection_not_found"> {
  const mine = and(eq(schema.account.id, id), eq(schema.account.userId, userId));
  const [current] = await db.select(accountColumns).from(schema.account).where(mine);
  if (!current) return "not_found";
  if (update.collectionId !== undefined && !(await ownsCollection(db, userId, update.collectionId))) {
    return "collection_not_found";
  }
  if (Object.keys(update).length === 0) return current;
  const [row] = await db.update(schema.account).set(update).where(mine).returning(accountColumns);
  return row ?? "not_found";
}

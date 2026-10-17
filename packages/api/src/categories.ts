import { schema, type Database } from "@adulting/database";
import type { CategoryType } from "@adulting/shared";
import type { CategoryCreate, CategoryRename } from "@adulting/validation";
import { and, asc, count, eq } from "drizzle-orm";
import { budgetIdFor, type BudgetFailure } from "./budget";

/** A budget-level income or expense label. */
export type Category = { id: string; name: string; type: CategoryType };

export const categoryColumns = { id: schema.category.id, name: schema.category.name, type: schema.category.type };

function ownCategory(userId: string, id: string) {
  return and(eq(schema.category.id, id), eq(schema.category.userId, userId));
}

/** The user's Categories, oldest first. */
export function listCategories(db: Database, userId: string): Promise<Category[]> {
  return db
    .select(categoryColumns)
    .from(schema.category)
    .where(eq(schema.category.userId, userId))
    .orderBy(asc(schema.category.seq));
}

/** Adds a Category to the Budget. It joins no Budget Month until it's added to one. */
export async function createCategory(db: Database, userId: string, input: CategoryCreate): Promise<Category> {
  const budgetId = await budgetIdFor(db, userId);
  const [row] = await db
    .insert(schema.category)
    .values({ userId, budgetId, ...input })
    .returning(categoryColumns);
  return row!;
}

/** Renames one of the user's Categories, in every Budget Month that plans for it. */
export async function renameCategory(
  db: Database,
  userId: string,
  id: string,
  input: CategoryRename,
): Promise<Category | BudgetFailure> {
  const [row] = await db
    .update(schema.category)
    .set({ name: input.name })
    .where(ownCategory(userId, id))
    .returning(categoryColumns);
  return row ?? { error: "not_found" };
}

/**
 * Deletes one of the user's Categories, taking it out of every Budget Month's plan, but only once it has
 * no Transactions, so no recorded money goes missing from a month's actuals.
 */
export async function deleteCategory(db: Database, userId: string, id: string): Promise<{ deleted: true } | BudgetFailure> {
  const [{ transactions } = { transactions: 0 }] = await db
    .select({ transactions: count() })
    .from(schema.transaction)
    .where(and(eq(schema.transaction.categoryId, id), eq(schema.transaction.userId, userId)));
  if (transactions > 0) return { error: "category_has_transactions", transactions };
  const deleted = await db.delete(schema.category).where(ownCategory(userId, id)).returning({ id: schema.category.id });
  return deleted.length > 0 ? { deleted: true } : { error: "not_found" };
}

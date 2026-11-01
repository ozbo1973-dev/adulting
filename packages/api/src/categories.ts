import { schema, type Database } from "@adulting/database";
import { calendarDateIn, monthOf, type CategoryType } from "@adulting/shared";
import type { CategoryCreate, CategoryFilter, CategoryUpdate } from "@adulting/validation";
import { and, asc, count, eq, gt, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import { budgetIdFor, type BudgetFailure } from "./budget";
import { getPreferences } from "./preferences";

/** A budget-level income or expense label. An archived one keeps what it has but takes nothing new (ADR 0004). */
export type Category = { id: string; name: string; type: CategoryType; archived: boolean };

/**
 * A Category as the Categories list shows it: with the Budget Months after the current one ("YYYY-MM", oldest
 * first) whose plan has it, which archiving it leaves alone for the user to unplan.
 */
export type ListedCategory = Category & { plannedLater: string[] };

export const categoryColumns = {
  id: schema.category.id,
  name: schema.category.name,
  type: schema.category.type,
  archived: sql<boolean>`${schema.category.archivedAt} is not null`.mapWith(Boolean),
};

function ownCategory(userId: string, id: string) {
  return and(eq(schema.category.id, id), eq(schema.category.userId, userId));
}

/** The months after the current one, in the user's time zone, that plan each of `categoryIds`. */
async function plannedLaterFor(db: Database, userId: string, categoryIds: string[]): Promise<Map<string, string[]>> {
  const later = new Map<string, string[]>();
  if (categoryIds.length === 0) return later;
  const { timeZone } = await getPreferences(db, userId);
  const rows = await db
    .select({ categoryId: schema.budgetMonthCategory.categoryId, month: schema.budgetMonth.month })
    .from(schema.budgetMonthCategory)
    .innerJoin(schema.budgetMonth, eq(schema.budgetMonth.id, schema.budgetMonthCategory.budgetMonthId))
    .where(
      and(
        eq(schema.budgetMonthCategory.userId, userId),
        inArray(schema.budgetMonthCategory.categoryId, categoryIds),
        gt(schema.budgetMonth.month, monthOf(calendarDateIn(timeZone ?? "UTC"))),
      ),
    )
    .orderBy(asc(schema.budgetMonth.month));
  for (const { categoryId, month } of rows) later.set(categoryId, [...(later.get(categoryId) ?? []), month]);
  return later;
}

/** The user's Categories matching `where`, oldest first, each with the later months that plan it. */
async function categoriesWhere(db: Database, userId: string, where?: SQL): Promise<ListedCategory[]> {
  const rows = await db
    .select(categoryColumns)
    .from(schema.category)
    .where(and(eq(schema.category.userId, userId), where))
    .orderBy(asc(schema.category.seq));
  const later = await plannedLaterFor(
    db,
    userId,
    rows.map((row) => row.id),
  );
  return rows.map((row) => ({ ...row, plannedLater: later.get(row.id) ?? [] }));
}

/**
 * The user's Categories, oldest first: every one, or with `archived`, only their archived (true) or active (false)
 * ones.
 */
export function listCategories(db: Database, userId: string, { archived }: Partial<CategoryFilter> = {}): Promise<ListedCategory[]> {
  const where =
    archived === undefined ? undefined : archived ? isNotNull(schema.category.archivedAt) : isNull(schema.category.archivedAt);
  return categoriesWhere(db, userId, where);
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

/**
 * Saves the changes in `update` to one of the user's Categories: a new name shows in every Budget Month that plans
 * for it, and `archived` archives or restores it. Archiving and restoring change no Budget Month's plan.
 */
export async function updateCategory(
  db: Database,
  userId: string,
  id: string,
  { archived, ...details }: CategoryUpdate,
): Promise<ListedCategory | BudgetFailure> {
  const [current] = await db
    .select({ archivedAt: schema.category.archivedAt })
    .from(schema.category)
    .where(ownCategory(userId, id));
  if (!current) return { error: "not_found" };
  // Archiving an archived Category keeps when it was first archived.
  const archivedAt = archived === undefined ? undefined : archived ? (current.archivedAt ?? new Date()) : null;
  const changes = { ...details, ...(archivedAt === undefined ? {} : { archivedAt }) };
  if (Object.keys(changes).length > 0) await db.update(schema.category).set(changes).where(ownCategory(userId, id));
  const [category] = await categoriesWhere(db, userId, eq(schema.category.id, id));
  return category ?? { error: "not_found" };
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

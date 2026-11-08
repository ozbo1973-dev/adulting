import { schema, type Database } from "@adulting/database";
import { monthIn, type CategoryType } from "@adulting/shared";
import type { CategoryCreate, CategoryFilter, CategoryUpdate } from "@adulting/validation";
import { and, asc, count, eq, gt, inArray, isNotNull, isNull, ne, sql, type SQL } from "drizzle-orm";
import { budgetIdFor, type BudgetFailure } from "./budget";
import { effectivePreferences } from "./effective-preferences";
import type { Caller } from "./households";

/** A budget-level income or expense label. An archived one keeps what it has but takes nothing new (ADR 0004). */
export type Category = { id: string; name: string; type: CategoryType; archived: boolean };

/**
 * A Category as the Categories list shows it: with the Budget Months after the current one ("YYYY-MM", oldest
 * first) whose plan has it, which archiving it leaves alone for the user to unplan, and whether it can be deleted
 * (it was never used, so has no history to lose).
 */
export type ListedCategory = Category & { plannedLater: string[]; deletable: boolean };

export const categoryColumns = {
  id: schema.category.id,
  name: schema.category.name,
  type: schema.category.type,
  archived: sql<boolean>`${schema.category.archivedAt} is not null`.mapWith(Boolean),
};

function ownCategory(householdId: string, id: string) {
  return and(eq(schema.category.id, id), eq(schema.category.householdId, householdId));
}

/** The months after the current one, in the caller's time zone, that plan each of `categoryIds`. */
async function plannedLaterFor(db: Database, { userId, householdId }: Caller, categoryIds: string[]): Promise<Map<string, string[]>> {
  const later = new Map<string, string[]>();
  if (categoryIds.length === 0) return later;
  const { timeZone } = await effectivePreferences(db, userId);
  const rows = await db
    .select({ categoryId: schema.budgetMonthCategory.categoryId, month: schema.budgetMonth.month })
    .from(schema.budgetMonthCategory)
    .innerJoin(schema.budgetMonth, eq(schema.budgetMonth.id, schema.budgetMonthCategory.budgetMonthId))
    .where(
      and(
        eq(schema.budgetMonthCategory.householdId, householdId),
        inArray(schema.budgetMonthCategory.categoryId, categoryIds),
        gt(schema.budgetMonth.month, monthIn(timeZone)),
      ),
    )
    .orderBy(asc(schema.budgetMonth.month));
  for (const { categoryId, month } of rows) later.set(categoryId, [...(later.get(categoryId) ?? []), month]);
  return later;
}

/** The Household's Categories matching `where`, oldest first. */
function categoriesWhere(db: Database, householdId: string, where?: SQL): Promise<Category[]> {
  return db
    .select(categoryColumns)
    .from(schema.category)
    .where(and(eq(schema.category.householdId, householdId), where))
    .orderBy(asc(schema.category.seq));
}

/** `categories` as the Categories list shows them: with the later months that plan each, and whether it's deletable. */
async function listed(db: Database, caller: Caller, categories: Category[]): Promise<ListedCategory[]> {
  const ids = categories.map((category) => category.id);
  const [later, uses] = await Promise.all([plannedLaterFor(db, caller, ids), usesOf(db, caller.householdId, ids)]);
  return categories.map((category) => ({
    ...category,
    plannedLater: later.get(category.id) ?? [],
    deletable: !uses.has(category.id),
  }));
}

/**
 * The Household's Categories, oldest first: every one, or with `archived`, only their archived (true) or active (false)
 * ones.
 */
export function listCategories(db: Database, householdId: string, { archived }: Partial<CategoryFilter> = {}): Promise<Category[]> {
  const where =
    archived === undefined ? undefined : archived ? isNotNull(schema.category.archivedAt) : isNull(schema.category.archivedAt);
  return categoriesWhere(db, householdId, where);
}

/**
 * The Categories `listCategories` gives, each with what the Categories list needs to manage it: the later months
 * that plan it and whether it can be deleted. Only that list needs them, so they're looked up apart.
 */
export async function listCategoriesWithUse(
  db: Database,
  caller: Caller,
  filter: Partial<CategoryFilter> = {},
): Promise<ListedCategory[]> {
  return listed(db, caller, await listCategories(db, caller.householdId, filter));
}

/** Adds a Category to the Budget. It joins no Budget Month until it's added to one. */
export async function createCategory(db: Database, householdId: string, input: CategoryCreate): Promise<Category> {
  const budgetId = await budgetIdFor(db, householdId);
  const [row] = await db
    .insert(schema.category)
    .values({ householdId, budgetId, ...input })
    .returning(categoryColumns);
  return row!;
}

/**
 * Saves the changes in `update` to one of the Household's Categories: a new name shows in every Budget Month that plans
 * for it, and `archived` archives or restores it. Archiving and restoring change no Budget Month's plan.
 */
export async function updateCategory(
  db: Database,
  caller: Caller,
  id: string,
  { archived, ...details }: CategoryUpdate,
): Promise<ListedCategory | BudgetFailure> {
  const [current] = await db
    .select({ archivedAt: schema.category.archivedAt })
    .from(schema.category)
    .where(ownCategory(caller.householdId, id));
  if (!current) return { error: "not_found" };
  // Archiving an archived Category keeps when it was first archived.
  const archivedAt = archived === undefined ? undefined : archived ? (current.archivedAt ?? new Date()) : null;
  const changes = { ...details, ...(archivedAt === undefined ? {} : { archivedAt }) };
  if (Object.keys(changes).length > 0) await db.update(schema.category).set(changes).where(ownCategory(caller.householdId, id));
  const [category] = await listed(db, caller, await categoriesWhere(db, caller.householdId, eq(schema.category.id, id)));
  return category ?? { error: "not_found" };
}

/**
 * How much history a Category has: its Transactions, and the Budget Months that plan a non-zero amount for it. Year
 * Totals lists an archived Category by the same rule, over one year's plan lines (`yearTotals` in @adulting/shared).
 */
export type CategoryUse = { transactions: number; plannedMonths: number };

/** The history each of `categoryIds` has; one with none is missing from the map. */
async function usesOf(db: Database, householdId: string, categoryIds: string[]): Promise<Map<string, CategoryUse>> {
  const uses = new Map<string, CategoryUse>();
  if (categoryIds.length === 0) return uses;
  const [transactions, planned] = await Promise.all([
    db
      .select({ categoryId: schema.transaction.categoryId, count: count() })
      .from(schema.transaction)
      .where(and(eq(schema.transaction.householdId, householdId), inArray(schema.transaction.categoryId, categoryIds)))
      .groupBy(schema.transaction.categoryId),
    db
      .select({ categoryId: schema.budgetMonthCategory.categoryId, count: count() })
      .from(schema.budgetMonthCategory)
      .where(
        and(
          eq(schema.budgetMonthCategory.householdId, householdId),
          inArray(schema.budgetMonthCategory.categoryId, categoryIds),
          ne(schema.budgetMonthCategory.plannedCents, 0),
        ),
      )
      .groupBy(schema.budgetMonthCategory.categoryId),
  ]);
  const currentUse = (id: string) => uses.get(id) ?? { transactions: 0, plannedMonths: 0 };
  for (const row of transactions) uses.set(row.categoryId, { ...currentUse(row.categoryId), transactions: row.count });
  for (const row of planned) uses.set(row.categoryId, { ...currentUse(row.categoryId), plannedMonths: row.count });
  return uses;
}

/**
 * Deletes one of the Household's Categories, but only one that was never used: no Transactions and no non-zero planned
 * amount in any Budget Month. Its $0 plan lines go with it. One with history is archived instead (ADR 0004).
 */
export async function deleteCategory(db: Database, householdId: string, id: string): Promise<{ deleted: true } | BudgetFailure> {
  const use = (await usesOf(db, householdId, [id])).get(id);
  if (use) return { error: "category_in_use", ...use };
  const deleted = await db.delete(schema.category).where(ownCategory(householdId, id)).returning({ id: schema.category.id });
  return deleted.length > 0 ? { deleted: true } : { error: "not_found" };
}

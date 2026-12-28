import { schema, type Database } from "@adulting/database";
import type { ActualLine } from "@adulting/shared";
import type { BudgetMonthCreate, BudgetMonthView, PlannedAmount } from "@adulting/validation";
import { and, asc, count, desc, eq, gte, isNull, lt } from "drizzle-orm";
import { dropReachedBaselines } from "./baseline-run";
import { budgetIdFor, unlessTaken, type BudgetFailure } from "./budget";
import { isFailure } from "./failure";
import { categoryColumns, type Category } from "./categories";
import { householdRowsById } from "./household-rows-by-id";
import { lockHousehold } from "./households";
import { monthRange } from "./list-filters";
import { actualsForMonth } from "./transactions";
import type { Writer } from "./writer";

export type PlannedCategory = Category & { plannedCents: number };

/**
 * `month` is "YYYY-MM", and `categories` come oldest first. Its actuals are what each Category's Transactions dated in
 * the month add up to, planned or not, in the whole Budget or the Collection viewed; compare them with `planVsActual`
 * from @adulting/shared. Its `transactionCount` is how many of the whole Household's Transactions are dated in the
 * month, whichever Collection is viewed: while there are any, the month can't be removed.
 */
export type BudgetMonth = {
  id: string;
  month: string;
  categories: PlannedCategory[];
  actuals: ActualLine[];
  transactionCount: number;
};

export type BudgetMonthSummary = { id: string; month: string };

const monthColumns = { id: schema.budgetMonth.id, month: schema.budgetMonth.month };

const plannedColumns = { ...categoryColumns, plannedCents: schema.budgetMonthCategory.plannedCents };

function ownMonth(householdId: string, month: string) {
  return and(eq(schema.budgetMonth.householdId, householdId), eq(schema.budgetMonth.month, month));
}

const ONE_PER_MONTH = "budget_month_budget_id_month_unique";

function plannedCategories(db: Database, budgetMonthId: string, categoryId?: string) {
  return db
    .select(plannedColumns)
    .from(schema.budgetMonthCategory)
    .innerJoin(schema.category, eq(schema.category.id, schema.budgetMonthCategory.categoryId))
    .where(
      and(
        eq(schema.budgetMonthCategory.budgetMonthId, budgetMonthId),
        categoryId === undefined ? undefined : eq(schema.budgetMonthCategory.categoryId, categoryId),
      ),
    )
    .orderBy(asc(schema.category.seq));
}

/** In every Collection, whichever one is viewed. */
async function countTransactionsIn(db: Writer, householdId: string, month: string) {
  const { from, until } = monthRange(month);
  const [{ transactions } = { transactions: 0 }] = await db
    .select({ transactions: count() })
    .from(schema.transaction)
    .where(
      and(
        eq(schema.transaction.householdId, householdId),
        gte(schema.transaction.date, from),
        lt(schema.transaction.date, until),
      ),
    );
  return transactions;
}

async function withPlan(
  db: Database,
  householdId: string,
  row: BudgetMonthSummary,
  view: BudgetMonthView = {},
): Promise<BudgetMonth> {
  return {
    ...row,
    categories: await plannedCategories(db, row.id),
    actuals: await actualsForMonth(db, householdId, row.month, view),
    transactionCount: await countTransactionsIn(db, householdId, row.month),
  };
}

export async function findMonth(db: Database, householdId: string, month: string) {
  const [row] = await db.select(monthColumns).from(schema.budgetMonth).where(ownMonth(householdId, month));
  return row;
}

/** Oldest first. */
export function listBudgetMonths(db: Writer, householdId: string): Promise<BudgetMonthSummary[]> {
  return db
    .select(monthColumns)
    .from(schema.budgetMonth)
    .where(eq(schema.budgetMonth.householdId, householdId))
    .orderBy(asc(schema.budgetMonth.month));
}

/** Its actuals are the whole Budget's, or only one Collection's if `view` names it. */
export async function getBudgetMonth(
  db: Database,
  householdId: string,
  month: string,
  view: BudgetMonthView = {},
): Promise<BudgetMonth | undefined> {
  const row = await findMonth(db, householdId, month);
  if (!row) return undefined;
  return withPlan(db, householdId, row, view);
}

/**
 * Starts a Budget Month as a copy of the latest one's Categories and planned amounts, leaving out archived ones.
 * The first month plans for every active Category, at zero. From then on each month's plan is its own.
 * Baselines end before the Budget starts, so a month in or before a Baseline's year removes those Baselines, once
 * `input.dropBaselineYears` confirms them (see dropReachedBaselines).
 */
export async function createBudgetMonth(
  db: Database,
  householdId: string,
  input: BudgetMonthCreate,
): Promise<BudgetMonth | BudgetFailure> {
  const budgetId = await budgetIdFor(db, householdId);
  const created = await unlessTaken(ONE_PER_MONTH, { error: "month_taken" }, () =>
    db.transaction(async (tx) => {
      // Held by saveBaseline too, so a Baseline saved meanwhile can't overlap the new month.
      await lockHousehold(tx, householdId);
      const refused = await dropReachedBaselines(tx, householdId, input.month, input.dropBaselineYears ?? []);
      if (refused) return refused;
      const [latest] = await tx
        .select({ id: schema.budgetMonth.id })
        .from(schema.budgetMonth)
        .where(eq(schema.budgetMonth.householdId, householdId))
        .orderBy(desc(schema.budgetMonth.month))
        .limit(1);
      const plan = latest
        ? await tx
            .select({
              categoryId: schema.budgetMonthCategory.categoryId,
              plannedCents: schema.budgetMonthCategory.plannedCents,
            })
            .from(schema.budgetMonthCategory)
            .innerJoin(schema.category, eq(schema.category.id, schema.budgetMonthCategory.categoryId))
            .where(and(eq(schema.budgetMonthCategory.budgetMonthId, latest.id), isNull(schema.category.archivedAt)))
        : (
            await tx
              .select({ categoryId: schema.category.id })
              .from(schema.category)
              .where(and(eq(schema.category.householdId, householdId), isNull(schema.category.archivedAt)))
          ).map(({ categoryId }) => ({ categoryId, plannedCents: 0 }));
      const [row] = await tx
        .insert(schema.budgetMonth)
        .values({ householdId, budgetId, month: input.month })
        .returning(monthColumns);
      if (plan.length > 0) {
        await tx
          .insert(schema.budgetMonthCategory)
          .values(plan.map((line) => ({ householdId, budgetMonthId: row!.id, ...line })));
      }
      return row!;
    }),
  );
  if (isFailure(created)) return created;
  return withPlan(db, householdId, created);
}

export async function planCategory(
  db: Database,
  householdId: string,
  month: string,
  categoryId: string,
  input: PlannedAmount,
): Promise<PlannedCategory | BudgetFailure> {
  const budgetMonth = await findMonth(db, householdId, month);
  if (!budgetMonth) return { error: "not_found" };
  const categories = await householdRowsById(db, householdId, schema.category, [categoryId], {
    archived: categoryColumns.archived,
  });
  const category = categories.get(categoryId);
  if (!category) return { error: "category_not_found" };
  // An archived Category's existing plan lines stay editable, but it joins no plan it isn't already in.
  if (category.archived && (await plannedCategories(db, budgetMonth.id, categoryId)).length === 0) {
    return { error: "category_archived" };
  }
  await db
    .insert(schema.budgetMonthCategory)
    .values({ householdId, budgetMonthId: budgetMonth.id, categoryId, plannedCents: input.plannedCents })
    .onConflictDoUpdate({
      target: [schema.budgetMonthCategory.budgetMonthId, schema.budgetMonthCategory.categoryId],
      set: { plannedCents: input.plannedCents },
    });
  const [planned] = await plannedCategories(db, budgetMonth.id, categoryId);
  return planned ?? { error: "category_not_found" };
}

/** Only this month's plan changes: the Category itself, and every other month's plan, keep it. */
export async function unplanCategory(
  db: Database,
  householdId: string,
  month: string,
  categoryId: string,
): Promise<{ deleted: true } | BudgetFailure> {
  const budgetMonth = await findMonth(db, householdId, month);
  if (!budgetMonth) return { error: "not_found" };
  const deleted = await db
    .delete(schema.budgetMonthCategory)
    .where(
      and(
        eq(schema.budgetMonthCategory.budgetMonthId, budgetMonth.id),
        eq(schema.budgetMonthCategory.categoryId, categoryId),
      ),
    )
    .returning({ categoryId: schema.budgetMonthCategory.categoryId });
  return deleted.length > 0 ? { deleted: true } : { error: "category_not_found" };
}

/**
 * Removes a month started by mistake, with its own plan lines. It's refused while any of the Household's Transactions
 * is dated in it, in whichever Collection. Transactions aren't linked to a month, so none are touched, and every other
 * month keeps its own plan.
 */
export async function removeBudgetMonth(
  db: Database,
  householdId: string,
  month: string,
): Promise<{ deleted: true } | BudgetFailure> {
  return db.transaction(async (tx): Promise<{ deleted: true } | BudgetFailure> => {
    const budgetMonth = await findMonth(tx, householdId, month);
    if (!budgetMonth) return { error: "not_found" };
    const transactions = await countTransactionsIn(tx, householdId, month);
    if (transactions > 0) return { error: "month_has_transactions", transactions };
    // Its plan lines go with it, through budget_month_category_month_fk's cascade.
    await tx.delete(schema.budgetMonth).where(eq(schema.budgetMonth.id, budgetMonth.id));
    return { deleted: true };
  });
}

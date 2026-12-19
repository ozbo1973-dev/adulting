import { schema, type Database } from "@adulting/database";
import type { ActualLine } from "@adulting/shared";
import type { BudgetMonthCreate, BudgetMonthView, PlannedAmount } from "@adulting/validation";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { dropReachedBaselines } from "./baseline-run";
import { budgetIdFor, unlessTaken, type BudgetFailure } from "./budget";
import { isFailure } from "./failure";
import { categoryColumns, type Category } from "./categories";
import { householdRowsById } from "./household-rows-by-id";
import { lockHousehold } from "./households";
import { actualsForMonth } from "./transactions";
import type { Writer } from "./writer";

/** A Category in one Budget Month's plan, with that month's planned amount in cents. */
export type PlannedCategory = Category & { plannedCents: number };

/**
 * A Budget Month ("YYYY-MM") and its own plan: its Categories, oldest first, with their planned amounts.
 * Its actuals are what each Category's Transactions dated in the month add up to, planned or not, in the
 * whole Budget or the Collection viewed; compare them with `planVsActual` from @adulting/shared.
 */
export type BudgetMonth = { id: string; month: string; categories: PlannedCategory[]; actuals: ActualLine[] };

export type BudgetMonthSummary = { id: string; month: string };

const monthColumns = { id: schema.budgetMonth.id, month: schema.budgetMonth.month };

const plannedColumns = { ...categoryColumns, plannedCents: schema.budgetMonthCategory.plannedCents };

function ownMonth(householdId: string, month: string) {
  return and(eq(schema.budgetMonth.householdId, householdId), eq(schema.budgetMonth.month, month));
}

/** The unique key that keeps a Budget to one of each month. */
const ONE_PER_MONTH = "budget_month_budget_id_month_unique";

/** The plan of the Budget Month `budgetMonthId`, narrowed to one Category if `categoryId` is given. */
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

/** A month with its plan, and its actuals in `view`. */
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
  };
}

/** One of the Household's Budget Months, without its plan, or undefined if they haven't started it. */
export async function findMonth(db: Database, householdId: string, month: string) {
  const [row] = await db.select(monthColumns).from(schema.budgetMonth).where(ownMonth(householdId, month));
  return row;
}

/** The Household's Budget Months, oldest first. */
export function listBudgetMonths(db: Writer, householdId: string): Promise<BudgetMonthSummary[]> {
  return db
    .select(monthColumns)
    .from(schema.budgetMonth)
    .where(eq(schema.budgetMonth.householdId, householdId))
    .orderBy(asc(schema.budgetMonth.month));
}

/**
 * One of the Household's Budget Months with its plan, or undefined if they haven't started that month. Its
 * actuals are the whole Budget's, or only one Collection's if `view` names it.
 */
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

/** Plans `plannedCents` for one of the Household's Categories in one of their months, adding it to that month's plan if needed. */
export async function planCategory(
  db: Database,
  householdId: string,
  month: string,
  categoryId: string,
  input: PlannedAmount,
): Promise<PlannedCategory | BudgetFailure> {
  const budgetMonth = await findMonth(db, householdId, month);
  if (!budgetMonth) return { error: "not_found" };
  const categories = await householdRowsById(db, householdId, schema.category, [categoryId], { archived: categoryColumns.archived });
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

/** Takes a Category out of one of the Household's months; the Category, and every other month, keep it. */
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

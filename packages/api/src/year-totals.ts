import { schema, type Database } from "@adulting/database";
import { yearTotals, type YearTotals } from "@adulting/shared";
import type { YearTotalsView } from "@adulting/validation";
import { and, eq, gte, lte } from "drizzle-orm";
import { withSnapshotsUpTo } from "./balance-snapshots";
import { accountsWhere, type BudgetFailure } from "./budget";
import { listCategories } from "./categories";
import { actualsBetween } from "./transactions";

/**
 * One calendar year of the user's Budget summed up by `yearTotals`, over every Account and Transaction in
 * it; a year with none of their Budget Months is not found.
 */
export async function getYearTotals(db: Database, userId: string, { year }: YearTotalsView): Promise<YearTotals | BudgetFailure> {
  const inYear = and(
    eq(schema.budgetMonth.userId, userId),
    gte(schema.budgetMonth.month, `${year}-01`),
    lte(schema.budgetMonth.month, `${year}-12`),
  );
  const months = await db.select({ month: schema.budgetMonth.month }).from(schema.budgetMonth).where(inYear);
  if (months.length === 0) return { error: "not_found" };
  const plans = await db
    .select({ categoryId: schema.budgetMonthCategory.categoryId, plannedCents: schema.budgetMonthCategory.plannedCents })
    .from(schema.budgetMonthCategory)
    .innerJoin(schema.budgetMonth, eq(schema.budgetMonth.id, schema.budgetMonthCategory.budgetMonthId))
    .where(inYear);
  const accounts = (await accountsWhere(db, userId)).map(({ id, name, type }) => ({ id, name, type }));
  return yearTotals({
    year,
    months: months.map(({ month }) => month),
    categories: await listCategories(db, userId),
    plans,
    actuals: await actualsBetween(db, userId, { from: `${year}-01-01`, until: `${Number(year) + 1}-01-01` }),
    accounts: await withSnapshotsUpTo(db, accounts, `${year}-12-31`),
  });
}

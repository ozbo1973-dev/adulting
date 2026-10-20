import { schema, type Database } from "@adulting/database";
import { yearTotals, type YearTotals } from "@adulting/shared";
import type { YearTotalsView } from "@adulting/validation";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { withSnapshotsUpTo } from "./balance-snapshots";
import { accountsWhere, type BudgetFailure } from "./budget";
import { listCategories } from "./categories";
import { monthRange } from "./list-filters";
import { actualsBetween } from "./transactions";

/**
 * One calendar year of the user's Budget summed up by `yearTotals`, over every Account, and the Transactions
 * from its first Budget Month to the end of its last, so a partial year has no figures from before it starts.
 * A year with none of their Budget Months is not found.
 */
export async function getYearTotals(db: Database, userId: string, { year }: YearTotalsView): Promise<YearTotals | BudgetFailure> {
  const inYear = and(
    eq(schema.budgetMonth.userId, userId),
    gte(schema.budgetMonth.month, `${year}-01`),
    lte(schema.budgetMonth.month, `${year}-12`),
  );
  const months = (
    await db.select({ month: schema.budgetMonth.month }).from(schema.budgetMonth).where(inYear).orderBy(asc(schema.budgetMonth.month))
  ).map(({ month }) => month);
  const [first, last] = [months[0], months.at(-1)];
  if (first === undefined || last === undefined) return { error: "not_found" };
  const plans = await db
    .select({ categoryId: schema.budgetMonthCategory.categoryId, plannedCents: schema.budgetMonthCategory.plannedCents })
    .from(schema.budgetMonthCategory)
    .innerJoin(schema.budgetMonth, eq(schema.budgetMonth.id, schema.budgetMonthCategory.budgetMonthId))
    .where(inYear);
  const accounts = (await accountsWhere(db, userId)).map(({ id, name, type }) => ({ id, name, type }));
  return yearTotals({
    year,
    months,
    categories: await listCategories(db, userId),
    plans,
    actuals: await actualsBetween(db, userId, { from: monthRange(first).from, until: monthRange(last).until }),
    accounts: await withSnapshotsUpTo(db, accounts, `${year}-12-31`),
  });
}

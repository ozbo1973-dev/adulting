import { schema, type Database } from "@adulting/database";
import { baselineFor, baselineYearTotals, previousYear, yearTotals, type YearTotals } from "@adulting/shared";
import type { YearTotalsView } from "@adulting/validation";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { withSnapshotsUpTo } from "./balance-snapshots";
import { getBaselineRun } from "./baseline-run";
import { accountsWhere, type BudgetFailure } from "./budget";
import { listCategories } from "./categories";
import { monthRange } from "./list-filters";
import { actualsBetween } from "./transactions";

/**
 * One calendar year of the Household's Budget or Baselines, over every Account. A Budget year is summed up by
 * `yearTotals` from the Transactions from its first Budget Month to the end of its last, so a partial year has no
 * figures from before it starts.
 * The Budget's first year is compared with the Baseline for the year just before it, when there is one; across a gap, with nothing.
 * A Baseline's year is its entered figures and Dec 31 balances, compared with the Baseline year before it (`baselineYearTotals`).
 * A year that is neither is not found.
 */
export async function getYearTotals(
  db: Database,
  householdId: string,
  { year }: YearTotalsView,
): Promise<YearTotals | BudgetFailure> {
  const inYear = and(
    eq(schema.budgetMonth.householdId, householdId),
    gte(schema.budgetMonth.month, `${year}-01`),
    lte(schema.budgetMonth.month, `${year}-12`),
  );
  const months = (
    await db
      .select({ month: schema.budgetMonth.month })
      .from(schema.budgetMonth)
      .where(inYear)
      .orderBy(asc(schema.budgetMonth.month))
  ).map(({ month }) => month);
  const accounts = (await accountsWhere(db, householdId)).map(({ id, name, type }) => ({ id, name, type }));
  const run = await getBaselineRun(db, householdId);
  const [first, last] = [months[0], months.at(-1)];
  if (first === undefined || last === undefined) {
    // A Baseline never shares a year with a Budget Month.
    const baseline = baselineFor(run, year);
    if (!baseline) return { error: "not_found" };
    return baselineYearTotals({
      baseline,
      previous: baselineFor(run, previousYear(year)),
      accounts: await withSnapshotsUpTo(db, accounts, `${year}-12-31`),
    });
  }
  const plans = await db
    .select({
      categoryId: schema.budgetMonthCategory.categoryId,
      plannedCents: schema.budgetMonthCategory.plannedCents,
    })
    .from(schema.budgetMonthCategory)
    .innerJoin(schema.budgetMonth, eq(schema.budgetMonth.id, schema.budgetMonthCategory.budgetMonthId))
    .where(inYear);
  // Baselines come before the Budget, so only its first year can have one for the year just before it.
  const baseline = baselineFor(run, previousYear(year));
  return yearTotals({
    year,
    months,
    categories: await listCategories(db, householdId),
    plans,
    actuals: await actualsBetween(db, householdId, { from: monthRange(first).from, until: monthRange(last).until }),
    accounts: await withSnapshotsUpTo(db, accounts, `${year}-12-31`),
    baseline,
  });
}

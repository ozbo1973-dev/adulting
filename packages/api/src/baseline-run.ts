import { schema, type Database } from "@adulting/database";
import { baselineLabel, baselineYear } from "@adulting/shared";
import { asc, eq, inArray } from "drizzle-orm";

/**
 * The Household's Baseline: the month it starts, its year and label (e.g. "2025 (Aug–Dec)"), its budget-wide
 * income and expense totals, and each Account's Dec 31 balance, in Account order. An Account with no
 * Baseline balance isn't in `balances`.
 */
export type Baseline = {
  startMonth: string;
  year: string;
  label: string;
  incomeCents: number;
  expenseCents: number;
  balances: { accountId: string; amountCents: number }[];
};

const baselineColumns = {
  id: schema.baseline.id,
  startMonth: schema.baseline.startMonth,
  incomeCents: schema.baseline.incomeCents,
  expenseCents: schema.baseline.expenseCents,
};

/** The Household's Baselines, oldest first: a run of years, empty if they haven't entered one. */
export async function getBaselineRun(db: Database, householdId: string): Promise<Baseline[]> {
  const rows = await db
    .select(baselineColumns)
    .from(schema.baseline)
    .where(eq(schema.baseline.householdId, householdId))
    .orderBy(asc(schema.baseline.startMonth));
  if (rows.length === 0) return [];
  const balances = await db
    .select({
      baselineId: schema.balanceSnapshot.baselineId,
      accountId: schema.balanceSnapshot.accountId,
      amountCents: schema.balanceSnapshot.amountCents,
    })
    .from(schema.balanceSnapshot)
    .innerJoin(schema.account, eq(schema.account.id, schema.balanceSnapshot.accountId))
    .where(
      inArray(
        schema.balanceSnapshot.baselineId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(asc(schema.account.seq));
  return rows.map(({ id, startMonth, incomeCents, expenseCents }) => ({
    startMonth,
    year: baselineYear(startMonth),
    label: baselineLabel(startMonth),
    incomeCents,
    expenseCents,
    balances: balances
      .filter((balance) => balance.baselineId === id)
      .map(({ accountId, amountCents }) => ({ accountId, amountCents })),
  }));
}

import { schema, type Database } from "@adulting/database";
import { asc, eq, inArray } from "drizzle-orm";

/**
 * One of the Household's Baselines: its full calendar year, "YYYY", its budget-wide income and expense totals,
 * and each Account's Dec 31 balance, in Account order. An Account with no Baseline balance isn't in `balances`.
 */
export type Baseline = {
  year: string;
  incomeCents: number;
  expenseCents: number;
  balances: { accountId: string; amountCents: number }[];
};

const baselineColumns = {
  id: schema.baseline.id,
  year: schema.baseline.year,
  incomeCents: schema.baseline.incomeCents,
  expenseCents: schema.baseline.expenseCents,
};

/** The Household's Baselines, oldest first: a run of years, empty if they haven't entered one. */
export async function getBaselineRun(db: Database, householdId: string): Promise<Baseline[]> {
  const rows = await db
    .select(baselineColumns)
    .from(schema.baseline)
    .where(eq(schema.baseline.householdId, householdId))
    .orderBy(asc(schema.baseline.year));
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
  return rows.map(({ id, year, incomeCents, expenseCents }) => ({
    year,
    incomeCents,
    expenseCents,
    balances: balances
      .filter((balance) => balance.baselineId === id)
      .map(({ accountId, amountCents }) => ({ accountId, amountCents })),
  }));
}

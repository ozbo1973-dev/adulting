import { schema, type Database } from "@adulting/database";
import { monthReachesBaseline } from "@adulting/shared";
import { asc, eq, inArray } from "drizzle-orm";
import type { Writer } from "./writer";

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

/**
 * Makes way for the Budget Month `month` in `tx`, which holds the Household's lock: removes every Baseline it reaches,
 * from its year on, so the run left is still consecutive and ends before it. Their Dec 31 balances stay, as ordinary
 * snapshots. Only when `confirmed` lists exactly those years, in any order; otherwise nothing changes and the answer
 * is the refusal naming them. With none to remove there's nothing to confirm, whatever `confirmed` says.
 */
export async function dropReachedBaselines(tx: Writer, householdId: string, month: string, confirmed: readonly string[]) {
  const run = await tx
    .select({ id: schema.baseline.id, year: schema.baseline.year })
    .from(schema.baseline)
    .where(eq(schema.baseline.householdId, householdId))
    .orderBy(asc(schema.baseline.year));
  const reached = run.filter(({ year }) => monthReachesBaseline(year, month));
  if (reached.length === 0) return undefined;
  const years = reached.map(({ year }) => year);
  if (years.join() !== [...confirmed].sort().join()) return { error: "month_drops_baseline", years } as const;
  const ids = reached.map(({ id }) => id);
  // Unlinked first: deleting a Baseline deletes the snapshots still linked to it.
  await tx.update(schema.balanceSnapshot).set({ baselineId: null }).where(inArray(schema.balanceSnapshot.baselineId, ids));
  await tx.delete(schema.baseline).where(inArray(schema.baseline.id, ids));
  return undefined;
}

import { schema, type Database } from "@adulting/database";
import { accountKind, baselineBlocksMonth, baselineDate, baselineLabel, baselineYear } from "@adulting/shared";
import type { BaselineInput } from "@adulting/validation";
import { asc, eq } from "drizzle-orm";
import { ONE_PER_DATE } from "./balance-snapshots";
import { accountsWhere, budgetIdFor, unlessTaken, type BudgetFailure } from "./budget";
import { listBudgetMonths } from "./budget-months";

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

/** The Household's Baseline, or undefined if they haven't entered one. */
export async function getBaseline(db: Database, householdId: string): Promise<Baseline | undefined> {
  const [row] = await db.select(baselineColumns).from(schema.baseline).where(eq(schema.baseline.householdId, householdId));
  if (!row) return undefined;
  const balances = await db
    .select({ accountId: schema.balanceSnapshot.accountId, amountCents: schema.balanceSnapshot.amountCents })
    .from(schema.balanceSnapshot)
    .innerJoin(schema.account, eq(schema.account.id, schema.balanceSnapshot.accountId))
    .where(eq(schema.balanceSnapshot.baselineId, row.id))
    .orderBy(asc(schema.account.seq));
  const { startMonth, incomeCents, expenseCents } = row;
  return { startMonth, year: baselineYear(startMonth), label: baselineLabel(startMonth), incomeCents, expenseCents, balances };
}

/**
 * Creates or replaces the Household's one Baseline, its balances with it: an Account left out of `balances` has
 * none. Its year must end before the first Budget Month, and each balance closes on Dec 31 of that year,
 * where the Account mustn't already have a snapshot of its own.
 */
export async function saveBaseline(db: Database, householdId: string, input: BaselineInput): Promise<Baseline | BudgetFailure> {
  const accounts = await accountsWhere(db, householdId);
  for (const { accountId, amountCents } of input.balances) {
    const account = accounts.find((each) => each.id === accountId);
    if (!account) return { error: "account_not_found" };
    if (accountKind(account.type) === "liability" && amountCents < 0) return { error: "negative_amount_owed" };
  }
  const [first] = await listBudgetMonths(db, householdId);
  if (first && baselineBlocksMonth(input.startMonth, first.month)) return { error: "baseline_overlaps_budget" };
  const budgetId = await budgetIdFor(db, householdId);
  const date = baselineDate(input.startMonth);
  const saved = await unlessTaken(ONE_PER_DATE, { error: "baseline_date_taken" }, () =>
    db.transaction(async (tx) => {
      const totals = { startMonth: input.startMonth, incomeCents: input.incomeCents, expenseCents: input.expenseCents };
      const [row] = await tx
        .insert(schema.baseline)
        .values({ householdId, budgetId, ...totals })
        .onConflictDoUpdate({ target: schema.baseline.householdId, set: totals })
        .returning({ id: schema.baseline.id });
      await tx.delete(schema.balanceSnapshot).where(eq(schema.balanceSnapshot.baselineId, row!.id));
      if (input.balances.length > 0) {
        await tx
          .insert(schema.balanceSnapshot)
          .values(input.balances.map((balance) => ({ householdId, baselineId: row!.id, date, ...balance })));
      }
    }),
  );
  if (saved !== undefined) return saved;
  return (await getBaseline(db, householdId))!;
}

/** Removes the Household's Baseline and its balances. */
export async function deleteBaseline(db: Database, householdId: string): Promise<{ deleted: true } | BudgetFailure> {
  const deleted = await db
    .delete(schema.baseline)
    .where(eq(schema.baseline.householdId, householdId))
    .returning({ id: schema.baseline.id });
  return deleted.length > 0 ? { deleted: true } : { error: "not_found" };
}

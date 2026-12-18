import { schema, type Database } from "@adulting/database";
import { accountKind, baselineBlocksMonth, baselineDate, baselineFor, baselineYear } from "@adulting/shared";
import type { BaselineInput } from "@adulting/validation";
import { eq } from "drizzle-orm";
import { ONE_PER_DATE } from "./balance-snapshots";
import { getBaselineRun, type Baseline } from "./baseline-run";
import { accountsWhere, budgetIdFor, unlessTaken, type BudgetFailure } from "./budget";
import { listBudgetMonths } from "./budget-months";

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
  return baselineFor(await getBaselineRun(db, householdId), baselineYear(input.startMonth))!;
}

/** Removes the Household's Baseline and its balances. */
export async function deleteBaseline(db: Database, householdId: string): Promise<{ deleted: true } | BudgetFailure> {
  const deleted = await db
    .delete(schema.baseline)
    .where(eq(schema.baseline.householdId, householdId))
    .returning({ id: schema.baseline.id });
  return deleted.length > 0 ? { deleted: true } : { error: "not_found" };
}

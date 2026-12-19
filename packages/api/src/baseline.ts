import { schema, type Database } from "@adulting/database";
import { accountKind, baselineDate, monthReachesBaseline } from "@adulting/shared";
import type { BaselineInput } from "@adulting/validation";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { ONE_PER_DATE } from "./balance-snapshots";
import { getBaselineRun, type Baseline } from "./baseline-run";
import { accountsWhere, budgetIdFor, unlessTaken, type BudgetFailure } from "./budget";
import { listBudgetMonths } from "./budget-months";
import { lockHousehold } from "./households";
import type { Writer } from "./writer";

type BaselineYearInput = BaselineInput["years"][number];

/**
 * The refusal for the first Baseline balance, oldest year first, that would close on a Dec 31 its Account already
 * has a balance of its own for, or undefined when there's none. The run's own balances don't count: they're replaced.
 */
async function refuseTakenDate(db: Writer, householdId: string, years: BaselineYearInput[]) {
  const taken = await db
    .select({ accountId: schema.balanceSnapshot.accountId, date: schema.balanceSnapshot.date })
    .from(schema.balanceSnapshot)
    .where(
      and(
        eq(schema.balanceSnapshot.householdId, householdId),
        isNull(schema.balanceSnapshot.baselineId),
        inArray(
          schema.balanceSnapshot.date,
          years.map(({ year }) => baselineDate(year)),
        ),
      ),
    );
  for (const { year, balances } of years) {
    for (const { accountId } of balances) {
      if (taken.some((each) => each.accountId === accountId && each.date === baselineDate(year))) {
        return { error: "baseline_date_taken", year, accountId } as const;
      }
    }
  }
  return undefined;
}

/**
 * Replaces the Household's whole run of Baselines with `input.years`, oldest first in the answer: a year already
 * there is updated in place, a new one added, and one left out removed with its Dec 31 balances. Each year's
 * balances are replaced too, so an Account left out has none. The newest year must end before the first Budget
 * Month, and each balance closes on Dec 31 of its year, where the Account mustn't already have a snapshot of its own.
 */
export async function saveBaseline(db: Database, householdId: string, input: BaselineInput): Promise<Baseline[] | BudgetFailure> {
  const years = [...input.years].sort((a, b) => a.year.localeCompare(b.year));
  const accounts = await accountsWhere(db, householdId);
  for (const { accountId, amountCents } of years.flatMap((year) => year.balances)) {
    const account = accounts.find((each) => each.id === accountId);
    if (!account) return { error: "account_not_found" };
    if (accountKind(account.type) === "liability" && amountCents < 0) return { error: "negative_amount_owed" };
  }
  const budgetId = await budgetIdFor(db, householdId);
  const refused = await unlessTaken(ONE_PER_DATE, { error: "raced" }, () =>
    db.transaction(async (tx): Promise<BudgetFailure | undefined> => {
      // Held by createBudgetMonth too, so a month started meanwhile can't reach the run.
      await lockHousehold(tx, householdId);
      const [first] = await listBudgetMonths(tx, householdId);
      // Named by the oldest year the Budget reaches, the one its first month is in when the run covers it.
      const overlapping = first && years.find(({ year }) => monthReachesBaseline(year, first.month));
      if (overlapping) return { error: "baseline_overlaps_budget", year: overlapping.year };
      const taken = await refuseTakenDate(tx, householdId, years);
      if (taken) return taken;
      const existing = await tx
        .select({ id: schema.baseline.id, year: schema.baseline.year })
        .from(schema.baseline)
        .where(eq(schema.baseline.householdId, householdId));
      // A removed year's balances go with it, by the snapshots' cascade.
      const removed = existing.filter((row) => !years.some(({ year }) => year === row.year));
      if (removed.length > 0) {
        await tx.delete(schema.baseline).where(
          inArray(
            schema.baseline.id,
            removed.map((row) => row.id),
          ),
        );
      }
      for (const { year, incomeCents, expenseCents, balances } of years) {
        let id = existing.find((row) => row.year === year)?.id;
        if (id) {
          await tx.update(schema.baseline).set({ incomeCents, expenseCents }).where(eq(schema.baseline.id, id));
          await tx.delete(schema.balanceSnapshot).where(eq(schema.balanceSnapshot.baselineId, id));
        } else {
          const [row] = await tx
            .insert(schema.baseline)
            .values({ householdId, budgetId, year, incomeCents, expenseCents })
            .returning({ id: schema.baseline.id });
          id = row!.id;
        }
        if (balances.length > 0) {
          const date = baselineDate(year);
          await tx
            .insert(schema.balanceSnapshot)
            .values(balances.map((balance) => ({ householdId, baselineId: id, date, ...balance })));
        }
      }
      return undefined;
    }),
  );
  if (refused?.error === "raced") {
    // An Account gained a balance of its own on one of the Dec 31s since the check above.
    const nowTaken = await refuseTakenDate(db, householdId, years);
    if (nowTaken) return nowTaken;
    throw new Error("A Baseline balance's date was taken, then freed, while it was saved");
  }
  if (refused) return refused;
  return getBaselineRun(db, householdId);
}

/** Removes every one of the Household's Baselines and their balances. */
export async function deleteBaseline(db: Database, householdId: string): Promise<{ deleted: true } | BudgetFailure> {
  const deleted = await db.transaction(async (tx) => {
    // Held by createBudgetMonth too, which removes Baselines and changes their balances in another order.
    await lockHousehold(tx, householdId);
    return tx
      .delete(schema.baseline)
      .where(eq(schema.baseline.householdId, householdId))
      .returning({ id: schema.baseline.id });
  });
  return deleted.length > 0 ? { deleted: true } : { error: "not_found" };
}

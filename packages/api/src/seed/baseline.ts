import { addMonths, monthOf, newestBaseline } from "@adulting/shared";
import type { BaselineInput } from "@adulting/validation";
import { getAccount } from "../balance-snapshots";
import { saveBaseline } from "../baseline";
import { getBudget } from "../budget";
import { isFailure } from "../failure";
import { listBudgetMonths } from "../budget-months";
import type { SeedPart } from ".";

/** Accounts opened after the Baselines' years: one entered at 0 in the newest Baseline only, one left out of them all. */
const OPENED_AT_ZERO = "Rental Checking";
const LEFT_OUT = "Whole Life Policy";

/** Each Baseline's income and expense totals, oldest first, so cash flow changes year to year. */
const CASH_FLOWS = [
  { incomeCents: 8_920_000, expenseCents: 8_410_000 },
  { incomeCents: 9_365_000, expenseCents: 8_705_000 },
  { incomeCents: 9_840_000, expenseCents: 8_965_000 },
];

/**
 * 3 Baselines, for the consecutive calendar years ending the one before the first seeded Budget Month: each with
 * its own income and expense totals, and each Account's Dec 31 balance, worked back from its first two seeded
 * snapshots at the same monthly pace.
 */
export const seedBaseline: SeedPart = async ({ db, householdId }) => {
  const [first] = await listBudgetMonths(db, householdId);
  if (!first) throw new Error("the Baseline is seeded after the Budget Months");
  const newestYear = Number(first.month.slice(0, 4)) - 1;
  const { collections } = await getBudget(db, householdId);
  const run: BaselineInput["years"] = CASH_FLOWS.map((cashFlow, index) => ({
    year: String(newestYear - (CASH_FLOWS.length - 1) + index),
    ...cashFlow,
    balances: [],
  }));
  for (const { id, name } of collections.flatMap((collection) => collection.accounts)) {
    if (name === LEFT_OUT) continue;
    if (name === OPENED_AT_ZERO) {
      newestBaseline(run)!.balances.push({ accountId: id, amountCents: 0 });
      continue;
    }
    // Newest first, so the oldest two are last.
    const [second, oldest] = (await getAccount(db, householdId, id))!.snapshots.slice(-2);
    const pace = second!.amountCents - oldest!.amountCents;
    // Months from the newest Baseline's Dec 31 to the oldest snapshot; each older Baseline is 12 more.
    let months = 0;
    while (addMonths(`${newestYear + 1}-01`, months) < monthOf(oldest!.date)) months++;
    run.forEach((baseline, index) => {
      const monthsBack = months + 12 * (run.length - 1 - index);
      baseline.balances.push({ accountId: id, amountCents: oldest!.amountCents - monthsBack * pace });
    });
  }
  const saved = await saveBaseline(db, householdId, { years: run });
  if (isFailure(saved)) throw new Error(`the seeded Baseline was refused: ${saved.error}`);
};

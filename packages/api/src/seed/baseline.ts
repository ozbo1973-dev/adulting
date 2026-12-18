import { addMonths, monthOf } from "@adulting/shared";
import { getAccount } from "../balance-snapshots";
import { saveBaseline } from "../baseline";
import { getBudget } from "../budget";
import { isFailure } from "../failure";
import { listBudgetMonths } from "../budget-months";
import type { SeedPart } from ".";

/** Accounts opened after the Baseline's year: entered with a Baseline balance of 0, or left out of it. */
const OPENED_AT_ZERO = "Rental Checking";
const LEFT_OUT = "Whole Life Policy";

/**
 * A Baseline for the calendar year before the first seeded Budget Month: its income and expense totals,
 * and each Account's Dec 31 balance, worked back from its first two seeded snapshots at the same monthly pace.
 */
export const seedBaseline: SeedPart = async ({ db, householdId }) => {
  const [first] = await listBudgetMonths(db, householdId);
  if (!first) throw new Error("the Baseline is seeded after the Budget Months");
  const year = Number(first.month.slice(0, 4)) - 1;
  const { collections } = await getBudget(db, householdId);
  const balances = [];
  for (const { id, name } of collections.flatMap((collection) => collection.accounts)) {
    if (name === LEFT_OUT) continue;
    if (name === OPENED_AT_ZERO) {
      balances.push({ accountId: id, amountCents: 0 });
      continue;
    }
    // Newest first, so the oldest two are last.
    const [second, oldest] = (await getAccount(db, householdId, id))!.snapshots.slice(-2);
    let months = 0;
    while (addMonths(`${year + 1}-01`, months) < monthOf(oldest!.date)) months++;
    balances.push({ accountId: id, amountCents: oldest!.amountCents - months * (second!.amountCents - oldest!.amountCents) });
  }
  const saved = await saveBaseline(db, householdId, {
    years: [{ year: String(year), incomeCents: 9_840_000, expenseCents: 8_965_000, balances }],
  });
  if (isFailure(saved)) throw new Error(`the seeded Baseline was refused: ${saved.error}`);
};

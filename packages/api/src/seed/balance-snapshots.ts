import { createBalanceSnapshot } from "../balance-snapshots";
import { getBudget } from "../budget";
import type { SeedPart } from ".";

/**
 * Each seeded Account's balance six months ago and how much it moves each month, in cents. The cash Accounts
 * start high enough that the 3 seeded Baselines, worked back at the same pace, stay above 0.
 */
const balances: Record<string, [startCents: number, monthlyChangeCents: number]> = {
  "Wells Fargo Joint": [1_482_013, 31_250],
  "Ally Savings": [2_450_000, 50_000],
  // Liabilities are amounts owed, paid down each month.
  "Joint Citi Card": [412_877, -48_200],
  "Home Mortgage": [31_284_512, -91_437],
  Home: [48_500_000, 150_000],
  "Vanguard Brokerage": [3_812_440, 61_903],
  "Fidelity 401(k)": [9_120_755, 128_310],
  "Whole Life Policy": [1_830_000, 12_500],
  "Rental Checking": [615_000, 42_180],
  "Rental Mortgage": [18_947_201, -62_814],
  "Maple Street Rental": [32_000_000, 100_000],
};

const MONTHS = 6;

/** "YYYY-MM-DD" for the 1st of the month `monthsAgo` months before `today`'s. */
function firstOfMonth(today: Date, monthsAgo: number) {
  const date = new Date(today.getFullYear(), today.getMonth() - monthsAgo, 1);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${date.getFullYear()}-${month}-01`;
}

/** A Balance Snapshot on the 1st of each of the last six months for every seeded Account. */
export const seedBalanceSnapshots: SeedPart = async ({ db, householdId, today }) => {
  const { collections } = await getBudget(db, householdId);
  for (const account of collections.flatMap((collection) => collection.accounts)) {
    const balance = balances[account.name];
    if (!balance) throw new Error(`no seeded balances for the account "${account.name}"`);
    const [startCents, monthlyChangeCents] = balance;
    for (let month = 0; month < MONTHS; month++) {
      await createBalanceSnapshot(db, householdId, {
        accountId: account.id,
        date: firstOfMonth(today, MONTHS - 1 - month),
        amountCents: startCents + month * monthlyChangeCents,
      });
    }
  }
};

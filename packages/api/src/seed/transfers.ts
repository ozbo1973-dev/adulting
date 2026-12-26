import { addMonths } from "@adulting/shared";
import { getBudget } from "../budget";
import { isFailure } from "../failure";
import { createTransfer } from "../transfers";
import type { SeedPart } from ".";

type SeededTransfer = { day: number; description: string; from: string; to: string; amountCents: number };

/** One month of the demo user's money moved between their own Accounts, by day of the month. */
const month: SeededTransfer[] = [
  { day: 2, description: "Monthly savings", from: "Wells Fargo Joint", to: "Ally Savings", amountCents: 50_000 },
  // Across Collections: Personal tops up the Rental property's checking.
  {
    day: 10,
    description: "Rental repairs reserve",
    from: "Wells Fargo Joint",
    to: "Rental Checking",
    amountCents: 30_000,
  },
  {
    day: 15,
    description: "Brokerage contribution",
    from: "Wells Fargo Joint",
    to: "Vanguard Brokerage",
    amountCents: 25_000,
  },
];

/** Transfers over the last three months ending today (matching the seeded Budget Months). */
export const seedTransfers: SeedPart = async ({ db, householdId, today, thisMonth }) => {
  const accounts = (await getBudget(db, householdId)).collections.flatMap((collection) => collection.accounts);
  const accountId = (name: string) => {
    const account = accounts.find((candidate) => candidate.name === name);
    if (!account) throw new Error(`no seeded account "${name}"`);
    return account.id;
  };

  for (let index = 0; index < 3; index++) {
    const seededMonth = addMonths(thisMonth, index - 2);
    for (const transfer of month) {
      // Nothing yet for the rest of this month.
      if (seededMonth === thisMonth && transfer.day > today.getDate()) continue;
      const result = await createTransfer(db, householdId, {
        date: `${seededMonth}-${String(transfer.day).padStart(2, "0")}`,
        amountCents: transfer.amountCents,
        description: transfer.description,
        fromAccountId: accountId(transfer.from),
        toAccountId: accountId(transfer.to),
      });
      if (isFailure(result)) throw new Error(`couldn't seed "${transfer.description}": ${result.error}`);
    }
  }
};

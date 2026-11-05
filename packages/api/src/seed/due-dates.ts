import { getBudget } from "../budget";
import { isFailure } from "../failure";
import { createDueDate } from "../due-dates";
import { daysBefore } from "./dates";
import type { SeedPart } from ".";

/**
 * The demo user's Due Dates: monthly bills, yearly premiums and taxes, and a one-off payment. The card payment and the
 * insurance premium fall due within their Reminder's 3 days, so they're Due Soon and the seed's sweep reminds of them.
 */
export const seedDueDates: SeedPart = async ({ db, userId, today, thisMonth }) => {
  const accounts = (await getBudget(db, userId)).collections.flatMap((collection) => collection.accounts);
  const accountId = (name: string) => {
    const account = accounts.find((candidate) => candidate.name === name);
    if (!account) throw new Error(`no seeded account "${name}"`);
    return account.id;
  };

  const dueDates = [
    { title: "Rent", date: `${thisMonth}-01`, repeat: "monthly", amountCents: 185_000, accountId: accountId("Wells Fargo Joint") },
    {
      title: "Joint Citi Card payment",
      date: daysBefore(today, -2),
      repeat: "monthly",
      amountCents: 64_250,
      accountId: accountId("Joint Citi Card"),
    },
    // A year ago less a day, so it next falls due tomorrow (or the day after, across a Feb 29).
    { title: "Home insurance premium", date: daysBefore(today, 364), repeat: "yearly", amountCents: 145_000 },
    { title: "Property tax", date: daysBefore(today, 320), repeat: "yearly", amountCents: 412_000, reminderDays: 14 },
    { title: "Estimated tax payment", date: daysBefore(today, -60), amountCents: 120_000, reminderDays: 7 },
  ] as const;
  for (const dueDate of dueDates) {
    const result = await createDueDate(db, userId, dueDate);
    if (isFailure(result)) throw new Error(`couldn't seed "${dueDate.title}": ${result.error}`);
  }
};

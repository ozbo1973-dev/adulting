import { schema } from "@adulting/database";
import { eq } from "drizzle-orm";
import { getBudget } from "../budget";
import { listCategories } from "../categories";
import { isFailure } from "../failure";
import { scheduleDueDateReminders } from "../due-date-reminders";
import { createDueDate, recordPaidDateTransaction, setDueDatePaid } from "../due-dates";
import { daysBefore } from "./dates";
import type { SeedPart } from ".";

/**
 * The demo user's Due Dates: monthly bills, yearly premiums and taxes, and a one-off payment. The card payment and the
 * water bill have expense Categories, the rest none. The card payment and the insurance premium fall due within their
 * Reminder's 4 and 3 days, so they're Due Soon and the seed's sweep reminds of them.
 * The water bill has a date passed unpaid, so it's Overdue and the sweep sends its Overdue Reminder; the streaming
 * subscription is on Autopay, so it has none, and is reminded on its next date to mark it paid instead.
 * The card payment's date four weeks ago is marked paid, with the Transaction it offered saved and linked to it.
 */
export const seedDueDates: SeedPart = async ({ db, userId, householdId, today, thisMonth }) => {
  const caller = { userId, householdId };
  const accounts = (await getBudget(db, householdId)).collections.flatMap((collection) => collection.accounts);
  const accountId = (name: string) => {
    const account = accounts.find((candidate) => candidate.name === name);
    if (!account) throw new Error(`no seeded account "${name}"`);
    return account.id;
  };
  const categories = await listCategories(db, householdId);
  const categoryId = (name: string) => {
    const category = categories.find((candidate) => candidate.name === name);
    if (!category) throw new Error(`no seeded category "${name}"`);
    return category.id;
  };

  const dueDates = [
    { title: "Rent", date: `${thisMonth}-01`, repeat: "monthly", amountCents: 185_000, accountId: accountId("Wells Fargo Joint") },
    // From 28 days ago, so it next falls due within 3 days (as months run 28 to 31 days). It reminds 4 days before, so
    // its Reminder was due a day or more ago, and the seed's sweep sends it whatever time of day the seed runs.
    {
      title: "Joint Citi Card payment",
      date: daysBefore(today, 28),
      repeat: "monthly",
      amountCents: 64_250,
      reminderDays: 4,
      accountId: accountId("Joint Citi Card"),
      categoryId: categoryId("Credit card payment"),
    },
    // A year ago less a day, so it next falls due tomorrow (or the day after, across a Feb 29).
    { title: "Home insurance premium", date: daysBefore(today, 364), repeat: "yearly", amountCents: 145_000 },
    { title: "Property tax", date: daysBefore(today, 320), repeat: "yearly", amountCents: 412_000, reminderDays: 14 },
    { title: "Estimated tax payment", date: daysBefore(today, -60), amountCents: 120_000, reminderDays: 7 },
    // Its dates have passed, but it's paid automatically, so they aren't Overdue.
    { title: "Streaming subscription", date: daysBefore(today, 10), repeat: "monthly", amountCents: 1_599, autopay: true },
    // Tracked from 35 days ago (below), so its date about 40 days ago isn't Overdue, but the one after it is.
    {
      title: "Water bill",
      date: daysBefore(today, 40),
      repeat: "monthly",
      amountCents: 6_800,
      categoryId: categoryId("Utilities"),
    },
  ] as const;
  const ids = new Map<string, string>();
  for (const dueDate of dueDates) {
    const result = await createDueDate(db, caller, dueDate);
    if (isFailure(result)) throw new Error(`couldn't seed "${dueDate.title}": ${result.error}`);
    ids.set(dueDate.title, result.id);
  }
  // As if added 35 days ago and left unpaid since; scheduled again, so the seed's sweep sends its Overdue Reminder.
  const water = ids.get("Water bill")!;
  await db
    .update(schema.dueDate)
    .set({ trackedSince: daysBefore(today, 35) })
    .where(eq(schema.dueDate.id, water));
  await scheduleDueDateReminders(db, householdId, { dueDateIds: [water] });

  // The card payment's first date, marked paid and its offered Transaction saved, so it's linked to that date and its
  // next date offers to pay from the same Account again.
  const card = ids.get("Joint Citi Card payment")!;
  const paidDate = daysBefore(today, 28);
  const marked = await setDueDatePaid(db, caller, card, paidDate, true);
  if (isFailure(marked)) throw new Error(`couldn't mark the card payment paid: ${marked.error}`);
  const recorded = await recordPaidDateTransaction(db, caller, card, paidDate, {
    date: paidDate,
    amountCents: 64_250,
    description: "Joint Citi Card payment",
    categoryId: categoryId("Credit card payment"),
    accountId: accountId("Wells Fargo Joint"),
    liabilityAccountId: accountId("Joint Citi Card"),
  });
  if (isFailure(recorded)) throw new Error(`couldn't record the card payment: ${recorded.error}`);
};

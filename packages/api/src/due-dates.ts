import { schema, type Database } from "@adulting/database";
import {
  DEFAULT_DUE_DATE_REMINDER_DAYS,
  addDays,
  dueDateOccurrenceStatus,
  dueDateOccurrences,
  dueDateOverdueDates,
  dueDateShownDates,
  dueDateStatus,
  dueDateTransactionPrefill,
  isDueDatePaid,
  nextDueDateOccurrence,
  type DueDateRepeat,
  type DueSoonOrOverdue,
  type TransactionPrefill,
} from "@adulting/shared";
import type { DueDateCreate, DueDateUpdate, TransactionCreate } from "@adulting/validation";
import { and, asc, eq, type SQL } from "drizzle-orm";
import type { BudgetFailure } from "./budget";
import { withLinkedTransactions, withPaidDates, type LinkedTransaction } from "./due-date-paid-dates";
import { scheduleDueDateReminders } from "./due-date-reminders";
import { effectivePreferences } from "./effective-preferences";
import { isFailure } from "./failure";
import type { Caller } from "./households";
import { isId } from "./id-param";
import { createTransaction, deleteTransaction, type Transaction } from "./transactions";

/** An Account a Due Date is for, by name. */
type NamedAccount = { id: string; name: string };

/** The expense Category a Due Date is for, by name, and whether it's since been archived (it stays set if so). */
type DueDateCategory = { id: string; name: string; archived: boolean };

/**
 * A finance date the user is reminded of, e.g. a bill or a tax payment: first on `date` ("YYYY-MM-DD"), and again
 * each month or year when it `repeat`s. Marking one of its dates paid offers a Transaction (each date's `prefill`),
 * linked to that date once the user saves it; it never records one itself.
 */
export type DueDate = {
  id: string;
  title: string;
  date: string;
  repeat: DueDateRepeat | null;
  /** Positive cents, or null when the user gave none. */
  amountCents: number | null;
  account: NamedAccount | null;
  category: DueDateCategory | null;
  /** How many days before each occurrence its Reminder is sent. */
  reminderDays: number;
  /** Whether it's paid automatically, so it's never Overdue. */
  autopay: boolean;
  /** Its next occurrence, today or later in the user's time zone; null once it has none still to come. */
  nextDate: string | null;
  /**
   * Its Overdue dates today, earliest first: those passed without being marked paid since it was created or Autopay
   * was last turned off. None with Autopay.
   */
  overdueDates: string[];
  /**
   * Its Due status today, in the user's time zone: Overdue while it has `overdueDates`; otherwise by its next date not
   * marked paid (`nextDate`, unless that's paid), Due Soon within `reminderDays` of it; null when neither.
   */
  status: DueSoonOrOverdue | null;
  /**
   * The dates shown to mark paid or undo, earliest first, each with its own Due status: its Overdue dates, its latest
   * date passed, and each from today up to and including its next one not marked paid.
   */
  dates: DueDateOnDate[];
};

/**
 * One date of a Due Date: whether the user marked it paid, its own Due status today, the Transaction recorded for it if
 * one was, and the Transaction it offers to record.
 */
export type DueDateOnDate = {
  date: string;
  paid: boolean;
  status: DueSoonOrOverdue | null;
  /**
   * The Transaction linked to this date, with its amount so undoing the date can name what it deletes; null until one
   * is recorded for it, and once that's deleted.
   */
  linkedTransaction: LinkedTransaction | null;
  /** The Transaction offered for this date, prefilled from the Due Date (see `dueDateTransactionPrefill`). */
  prefill: TransactionPrefill;
};

/** One occurrence of a Due Date still to come, with what its Due Date is for: its amount, Account and Category. */
export type UpcomingDueDate = {
  dueDateId: string;
  title: string;
  amountCents: number | null;
  account: NamedAccount | null;
  category: DueDateCategory | null;
} & DueDateOnDate;

/**
 * Why a change to a Due Date didn't happen. Another Household's Due Dates, Accounts and Categories are "not found"; an
 * income Category, or an archived one newly set, is refused.
 */
export type DueDateFailure =
  | { error: "not_found" }
  | { error: "account_not_found" }
  | { error: "category_not_found" }
  | { error: "category_not_expense" }
  | { error: "category_archived" }
  | { error: "not_due_on_date" }
  | { error: "not_paid" }
  | { error: "transaction_recorded" };

/** How far ahead the upcoming occurrences run, in days from today. */
export const UPCOMING_DUE_DATE_DAYS = 60;

const dueDateColumns = {
  id: schema.dueDate.id,
  title: schema.dueDate.title,
  date: schema.dueDate.date,
  repeat: schema.dueDate.repeat,
  amountCents: schema.dueDate.amountCents,
  reminderDays: schema.dueDate.reminderDays,
  autopay: schema.dueDate.autopay,
  trackedSince: schema.dueDate.trackedSince,
  accountId: schema.account.id,
  accountName: schema.account.name,
  accountType: schema.account.type,
  categoryId: schema.category.id,
  categoryName: schema.category.name,
  categoryArchivedAt: schema.category.archivedAt,
};

function ownDueDate(householdId: string, id: string) {
  return and(eq(schema.dueDate.id, id), eq(schema.dueDate.householdId, householdId));
}

/**
 * The user's Due Dates matching `where`, in creation order, with their Accounts (and their types), Categories, the
 * dates marked paid and the Transactions linked to those.
 */
async function dueDatesWhere(db: Database, householdId: string, where?: SQL) {
  const rows = await db
    .select(dueDateColumns)
    .from(schema.dueDate)
    .leftJoin(schema.account, eq(schema.account.id, schema.dueDate.accountId))
    .leftJoin(schema.category, eq(schema.category.id, schema.dueDate.categoryId))
    .where(and(eq(schema.dueDate.householdId, householdId), where))
    .orderBy(asc(schema.dueDate.seq));
  const dueDates = rows.map(({ accountId, accountName, accountType, categoryId, categoryName, categoryArchivedAt, ...row }) => ({
    ...row,
    account:
      accountId === null || accountName === null || accountType === null
        ? null
        : { id: accountId, name: accountName, type: accountType },
    category:
      categoryId === null || categoryName === null
        ? null
        : { id: categoryId, name: categoryName, archived: categoryArchivedAt !== null },
  }));
  return withLinkedTransactions(db, await withPaidDates(db, dueDates));
}

/** A Due Date as loaded, before it's given on a day. */
type LoadedDueDate = Awaited<ReturnType<typeof dueDatesWhere>>[number];

/** A loaded Due Date's Account as the API names it, without its type. */
function namedAccount({ account }: LoadedDueDate): NamedAccount | null {
  return account && { id: account.id, name: account.name };
}

/**
 * One date of `dueDate` on `today`: whether it's marked paid, its own Due status, its linked Transaction and the
 * Transaction it offers.
 */
function onDate(dueDate: LoadedDueDate, date: string, today: string): DueDateOnDate {
  return {
    date,
    paid: isDueDatePaid(dueDate, date),
    status: dueDateOccurrenceStatus(dueDate, date, today),
    linkedTransaction: dueDate.transactions.get(date) ?? null,
    prefill: dueDateTransactionPrefill(dueDate, date, { today, paidFromAccountId: dueDate.paidFromAccountId }),
  };
}

/**
 * A Due Date as the API gives it on `today`: with its next date, its Overdue dates, its Due status and the dates shown
 * to mark paid. What it's tracked from and its paid dates stay inside.
 */
function dueDateAsOf(dueDate: LoadedDueDate, today: string): DueDate {
  const { id, title, date, repeat, amountCents, category, reminderDays, autopay } = dueDate;
  return {
    id,
    title,
    date,
    repeat,
    amountCents,
    account: namedAccount(dueDate),
    category,
    reminderDays,
    autopay,
    nextDate: nextDueDateOccurrence(dueDate, today) ?? null,
    overdueDates: dueDateOverdueDates(dueDate, today),
    status: dueDateStatus(dueDate, today),
    dates: dueDateShownDates(dueDate, today).map((shown) => onDate(dueDate, shown, today)),
  };
}

/**
 * The user's Due Dates: the Overdue ones first, then those with an occurrence still to come, soonest first, then
 * those without; each in the order they were added within that.
 */
export async function listDueDates(db: Database, caller: Caller): Promise<DueDate[]> {
  const { today } = await effectivePreferences(db, caller.userId);
  const dueDates = (await dueDatesWhere(db, caller.householdId)).map((dueDate) => dueDateAsOf(dueDate, today));
  // A stable sort, so the creation order breaks ties.
  return dueDates.sort((a, b) => {
    const overdue = Number(b.status === "overdue") - Number(a.status === "overdue");
    if (overdue !== 0 || a.status === "overdue") return overdue;
    if (a.nextDate === null || b.nextDate === null) return Number(a.nextDate === null) - Number(b.nextDate === null);
    return a.nextDate.localeCompare(b.nextDate);
  });
}

/** One of the user's Due Dates, or undefined if they have no such Due Date. */
async function getDueDate(db: Database, caller: Caller, id: string): Promise<DueDate | undefined> {
  if (!isId(id)) return undefined;
  const [dueDate] = await dueDatesWhere(db, caller.householdId, eq(schema.dueDate.id, id));
  return dueDate && dueDateAsOf(dueDate, (await effectivePreferences(db, caller.userId)).today);
}

/** Each occurrence of the user's Due Dates from today to `UPCOMING_DUE_DATE_DAYS` ahead, soonest first. */
export async function listUpcomingDueDates(db: Database, caller: Caller): Promise<UpcomingDueDate[]> {
  const { today } = await effectivePreferences(db, caller.userId);
  const until = addDays(today, UPCOMING_DUE_DATE_DAYS);
  const occurrences = (await dueDatesWhere(db, caller.householdId)).flatMap((dueDate) =>
    dueDateOccurrences(dueDate, today, until).map((date) => ({
      dueDateId: dueDate.id,
      title: dueDate.title,
      amountCents: dueDate.amountCents,
      account: namedAccount(dueDate),
      category: dueDate.category,
      ...onDate(dueDate, date, today),
    })),
  );
  // A stable sort: a Due Date occurs once a day, so those on the same day stay in the order they were added.
  return occurrences.sort((a, b) => a.date.localeCompare(b.date));
}

/** Whether `accountId`, if given, is one of the user's Accounts. */
async function ownsAccount(db: Database, householdId: string, accountId: string | null | undefined) {
  if (accountId === null || accountId === undefined) return true;
  const [row] = await db
    .select({ id: schema.account.id })
    .from(schema.account)
    .where(and(eq(schema.account.id, accountId), eq(schema.account.householdId, householdId)));
  return row !== undefined;
}

/**
 * Why `categoryId`, if given, can't be set on one of the user's Due Dates: it must be one of their expense Categories,
 * and an active one unless it's the Due Date's `currentCategoryId` already, which an archived one keeps.
 */
async function categoryRefusal(
  db: Database,
  householdId: string,
  categoryId: string | null | undefined,
  currentCategoryId?: string,
): Promise<DueDateFailure | undefined> {
  if (categoryId === null || categoryId === undefined) return undefined;
  const [category] = await db
    .select({ type: schema.category.type, archivedAt: schema.category.archivedAt })
    .from(schema.category)
    .where(and(eq(schema.category.id, categoryId), eq(schema.category.householdId, householdId)));
  if (!category) return { error: "category_not_found" };
  if (category.type !== "expense") return { error: "category_not_expense" };
  if (category.archivedAt !== null && categoryId !== currentCategoryId) return { error: "category_archived" };
  return undefined;
}

/**
 * Adds a Due Date for the user and schedules its Reminders: 3 days before each occurrence unless `input` says
 * otherwise.
 */
export async function createDueDate(
  db: Database,
  caller: Caller,
  { reminderDays = DEFAULT_DUE_DATE_REMINDER_DAYS, ...input }: DueDateCreate,
): Promise<DueDate | DueDateFailure> {
  if (!(await ownsAccount(db, caller.householdId, input.accountId))) return { error: "account_not_found" };
  const refused = await categoryRefusal(db, caller.householdId, input.categoryId);
  if (refused) return refused;
  const { today } = await effectivePreferences(db, caller.userId);
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(schema.dueDate)
      .values({ householdId: caller.householdId, ...input, reminderDays, trackedSince: today, createdAt: new Date() })
      .returning({ id: schema.dueDate.id });
    await scheduleDueDateReminders(tx, caller.householdId, { dueDateIds: [row!.id] });
    return row!.id;
  });
  return (await getDueDate(db, caller, id))!;
}

/**
 * Saves the changes in `update` to one of the user's Due Dates, and schedules its Reminders again for what it is now.
 * Turning Autopay off tracks its dates from today, so only those from today on can be Overdue.
 */
export async function updateDueDate(
  db: Database,
  caller: Caller,
  id: string,
  update: DueDateUpdate,
): Promise<DueDate | DueDateFailure> {
  const current = await getDueDate(db, caller, id);
  if (!current) return { error: "not_found" };
  if (!(await ownsAccount(db, caller.householdId, update.accountId))) return { error: "account_not_found" };
  const refused = await categoryRefusal(db, caller.householdId, update.categoryId, current.category?.id);
  if (refused) return refused;
  if (Object.keys(update).length > 0) {
    const autopayOff = current.autopay && update.autopay === false;
    const trackedSince = autopayOff ? { trackedSince: (await effectivePreferences(db, caller.userId)).today } : {};
    await db.transaction(async (tx) => {
      await tx
        .update(schema.dueDate)
        .set({ ...update, ...trackedSince })
        .where(ownDueDate(caller.householdId, id));
      await scheduleDueDateReminders(tx, caller.householdId, { dueDateIds: [id] });
    });
  }
  return (await getDueDate(db, caller, id)) ?? { error: "not_found" };
}

/** Deletes one of the user's Due Dates, and with it the Reminders it has yet to send. */
export async function deleteDueDate(db: Database, caller: Caller, id: string): Promise<{ deleted: true } | DueDateFailure> {
  const deleted = await db.delete(schema.dueDate).where(ownDueDate(caller.householdId, id)).returning({ id: schema.dueDate.id });
  return deleted.length > 0 ? { deleted: true } : { error: "not_found" };
}

/**
 * Marks one date of one of the user's Due Dates paid, or with `paid` false undoes that: today's, a future one or a
 * past one, as long as the Due Date falls on it. Marking it records no Transaction: the date then offers one (its
 * `prefill`), which `recordPaidDateTransaction` records once the user saves it. Undoing it deletes the Transaction
 * recorded for it, if one was, together with the mark (`transactionDeleted` says whether one was, so the Budget can be
 * shown again). Its schedule stays; its Overdue Reminders are scheduled again, so a date marked paid isn't sent one and
 * one undone is.
 */
export async function setDueDatePaid(
  db: Database,
  caller: Caller,
  id: string,
  date: string,
  paid: boolean,
): Promise<(DueDate & { transactionDeleted: boolean }) | DueDateFailure> {
  const current = await getDueDate(db, caller, id);
  if (!current) return { error: "not_found" };
  if (dueDateOccurrences(current, date, date).length === 0) return { error: "not_due_on_date" };
  const transactionDeleted = await db.transaction(async (tx) => {
    let deleted = false;
    if (paid) {
      await tx.insert(schema.dueDatePaidDate).values({ dueDateId: id, date }).onConflictDoNothing();
    } else {
      const [mark] = await tx
        .delete(schema.dueDatePaidDate)
        .where(and(eq(schema.dueDatePaidDate.dueDateId, id), eq(schema.dueDatePaidDate.date, date)))
        .returning({ transactionId: schema.dueDatePaidDate.transactionId });
      if (mark?.transactionId) {
        // Both go or neither: a Transaction that won't delete rolls the mark back too.
        if (isFailure(await deleteTransaction(tx, caller.householdId, mark.transactionId))) {
          throw new Error(`Couldn't delete the Transaction linked to ${date} of Due Date ${id}`);
        }
        deleted = true;
      }
    }
    await scheduleDueDateReminders(tx, caller.householdId, { dueDateIds: [id] });
    return deleted;
  });
  const updated = await getDueDate(db, caller, id);
  return updated ? { ...updated, transactionDeleted } : { error: "not_found" };
}

/** Why a paid date's Transaction wasn't recorded: something about the date, or the Transaction's own `failure`. */
export type PaidDateTransactionFailure = DueDateFailure | { error: "transaction_refused"; failure: BudgetFailure };

/**
 * Records `input` as the Transaction for one date of one of the user's Due Dates, linked to that date: the one it
 * offered, as the user saved it. A date not marked paid (or that the Due Date no longer falls on), or one with a
 * Transaction already, is refused; otherwise it's checked like any Transaction.
 */
export async function recordPaidDateTransaction(
  db: Database,
  caller: Caller,
  id: string,
  date: string,
  input: TransactionCreate,
): Promise<Transaction | PaidDateTransactionFailure> {
  const current = await getDueDate(db, caller, id);
  if (!current) return { error: "not_found" };
  if (dueDateOccurrences(current, date, date).length === 0) return { error: "not_due_on_date" };
  const paidDate = and(eq(schema.dueDatePaidDate.dueDateId, id), eq(schema.dueDatePaidDate.date, date));
  return db.transaction(async (tx): Promise<Transaction | PaidDateTransactionFailure> => {
    // Locked, so two saved at once record one Transaction between them.
    const [mark] = await tx
      .select({ transactionId: schema.dueDatePaidDate.transactionId })
      .from(schema.dueDatePaidDate)
      .where(paidDate)
      .for("update");
    if (!mark) return { error: "not_paid" };
    if (mark.transactionId !== null) return { error: "transaction_recorded" };
    const transaction = await createTransaction(tx, caller.householdId, input);
    if (isFailure(transaction)) return { error: "transaction_refused", failure: transaction };
    await tx.update(schema.dueDatePaidDate).set({ transactionId: transaction.id }).where(paidDate);
    return transaction;
  });
}

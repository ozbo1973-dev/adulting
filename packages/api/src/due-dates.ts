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
import { householdRowsById } from "./household-rows-by-id";
import type { Caller } from "./households";
import { isId } from "./id-param";
import { createTransaction, deleteTransaction, type Transaction } from "./transactions";

type NamedAccount = { id: string; name: string };

/** An archived Category stays set. */
type DueDateCategory = { id: string; name: string; archived: boolean };

/**
 * A finance date the user is reminded of, e.g. a bill or a tax payment; `date` is its first, "YYYY-MM-DD". Marking one
 * of its dates paid offers a Transaction (each date's `prefill`); it never records one itself.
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
  /** Days before each occurrence its Reminder is sent. */
  reminderDays: number;
  /** Paid automatically, so it's never Overdue. */
  autopay: boolean;
  /** Today or later, in the user's time zone. */
  nextDate: string | null;
  /**
   * Earliest first: those passed without being marked paid since it was created or Autopay was last turned off. None
   * with Autopay.
   */
  overdueDates: string[];
  /**
   * In the user's time zone: Overdue while it has `overdueDates`; otherwise by its next date not marked paid
   * (`nextDate`, unless that's paid).
   */
  status: DueSoonOrOverdue | null;
  /**
   * The dates shown to mark paid or undo, earliest first, each with its own Due status: its Overdue dates, its latest
   * date passed, and each from today up to and including its next one not marked paid.
   */
  dates: DueDateOnDate[];
};

export type DueDateOnDate = {
  date: string;
  paid: boolean;
  status: DueSoonOrOverdue | null;
  /**
   * The Transaction linked to this date, with its amount so undoing the date can name what it deletes; null until one
   * is recorded for it, and once that's deleted.
   */
  linkedTransaction: LinkedTransaction | null;
  prefill: TransactionPrefill;
};

export type UpcomingDueDate = {
  dueDateId: string;
  title: string;
  amountCents: number | null;
  account: NamedAccount | null;
  category: DueDateCategory | null;
} & DueDateOnDate;

/** Another Household's Due Dates, Accounts and Categories are "not found". */
export type DueDateFailure =
  | { error: "not_found" }
  | { error: "account_not_found" }
  | { error: "category_not_found" }
  | { error: "category_not_expense" }
  | { error: "category_archived" }
  | { error: "not_due_on_date" }
  | { error: "not_paid" }
  | { error: "transaction_recorded" };

/** In days from today. */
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

/** In creation order. */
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

type LoadedDueDate = Awaited<ReturnType<typeof dueDatesWhere>>[number];

function namedAccount({ account }: LoadedDueDate): NamedAccount | null {
  return account && { id: account.id, name: account.name };
}

function onDate(dueDate: LoadedDueDate, date: string, today: string): DueDateOnDate {
  return {
    date,
    paid: isDueDatePaid(dueDate, date),
    status: dueDateOccurrenceStatus(dueDate, date, today),
    linkedTransaction: dueDate.transactions.get(date) ?? null,
    prefill: dueDateTransactionPrefill(dueDate, date, { today, paidFromAccountId: dueDate.paidFromAccountId }),
  };
}

/** What it's tracked from and its paid dates stay inside. */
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

async function getDueDate(db: Database, caller: Caller, id: string): Promise<DueDate | undefined> {
  if (!isId(id)) return undefined;
  const [dueDate] = await dueDatesWhere(db, caller.householdId, eq(schema.dueDate.id, id));
  return dueDate && dueDateAsOf(dueDate, (await effectivePreferences(db, caller.userId)).today);
}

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

/** An archived Category is refused unless it's the Due Date's `currentCategoryId` already, which it keeps. */
async function categoryRefusal(
  db: Database,
  householdId: string,
  categoryId: string | null | undefined,
  currentCategoryId?: string,
): Promise<DueDateFailure | undefined> {
  if (categoryId == null) return undefined;
  const category = (
    await householdRowsById(db, householdId, schema.category, [categoryId], {
      type: schema.category.type,
      archivedAt: schema.category.archivedAt,
    })
  ).get(categoryId);
  if (!category) return { error: "category_not_found" };
  if (category.type !== "expense") return { error: "category_not_expense" };
  if (category.archivedAt !== null && categoryId !== currentCategoryId) return { error: "category_archived" };
  return undefined;
}

export async function createDueDate(
  db: Database,
  caller: Caller,
  { reminderDays = DEFAULT_DUE_DATE_REMINDER_DAYS, ...input }: DueDateCreate,
): Promise<DueDate | DueDateFailure> {
  const accounts = await householdRowsById(db, caller.householdId, schema.account, [input.accountId]);
  if (input.accountId != null && !accounts.has(input.accountId)) return { error: "account_not_found" };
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

/** Turning Autopay off tracks its dates from today, so only those from today on can be Overdue. */
export async function updateDueDate(
  db: Database,
  caller: Caller,
  id: string,
  update: DueDateUpdate,
): Promise<DueDate | DueDateFailure> {
  const current = await getDueDate(db, caller, id);
  if (!current) return { error: "not_found" };
  const accounts = await householdRowsById(db, caller.householdId, schema.account, [update.accountId]);
  if (update.accountId != null && !accounts.has(update.accountId)) return { error: "account_not_found" };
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

/** The Reminders it has yet to send go with it. */
export async function deleteDueDate(db: Database, caller: Caller, id: string): Promise<{ deleted: true } | DueDateFailure> {
  const deleted = await db.delete(schema.dueDate).where(ownDueDate(caller.householdId, id)).returning({ id: schema.dueDate.id });
  return deleted.length > 0 ? { deleted: true } : { error: "not_found" };
}

/**
 * Marking a date records no Transaction: the date then offers one (its `prefill`), which `recordPaidDateTransaction`
 * records once the user saves it. `transactionDeleted` says whether undoing deleted one, so the Budget can be shown
 * again. Its Overdue Reminders are scheduled again, so a date marked paid isn't sent one and one undone is.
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

export type PaidDateTransactionFailure = DueDateFailure | { error: "transaction_refused"; failure: BudgetFailure };

/** `input` is the Transaction the date offered, as the user saved it, and is checked like any Transaction. */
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

import { schema, type Database } from "@adulting/database";
import {
  DEFAULT_DUE_DATE_REMINDER_DAYS,
  addDays,
  dueDateOccurrenceStatus,
  dueDateOccurrences,
  dueDateStatus,
  nextDueDateOccurrence,
  type DueDateRepeat,
  type DueSoonOrOverdue,
} from "@adulting/shared";
import type { DueDateCreate, DueDateUpdate } from "@adulting/validation";
import { and, asc, eq, type SQL } from "drizzle-orm";
import { scheduleDueDateReminders } from "./due-date-reminders";
import { effectivePreferences } from "./effective-preferences";
import { isId } from "./id-param";

/** An Account a Due Date is for, by name. */
type NamedAccount = { id: string; name: string };

/**
 * A finance date the user is reminded of, e.g. a bill or a tax payment: first on `date` ("YYYY-MM-DD"), and again
 * each month or year when it `repeat`s. It never creates a Transaction.
 */
export type DueDate = {
  id: string;
  title: string;
  date: string;
  repeat: DueDateRepeat | null;
  /** Positive cents, or null when the user gave none. */
  amountCents: number | null;
  account: NamedAccount | null;
  /** How many days before each occurrence its Reminder is sent. */
  reminderDays: number;
  /** Its next occurrence, today or later in the user's time zone; null once it has none still to come. */
  nextDate: string | null;
  /** Its Due status today, in the user's time zone: Due Soon within `reminderDays` of `nextDate`; null when neither. */
  status: DueSoonOrOverdue | null;
};

/** One occurrence of a Due Date still to come. */
export type UpcomingDueDate = {
  dueDateId: string;
  title: string;
  date: string;
  amountCents: number | null;
  account: NamedAccount | null;
  /** This date's own Due status today; null when it's neither Due Soon nor Overdue. */
  status: DueSoonOrOverdue | null;
};

/** Why a change to a Due Date didn't happen. Another user's Due Dates and Accounts are "not found". */
export type DueDateFailure = { error: "not_found" } | { error: "account_not_found" };

/** How far ahead the upcoming occurrences run, in days from today. */
export const UPCOMING_DUE_DATE_DAYS = 60;

const dueDateColumns = {
  id: schema.dueDate.id,
  title: schema.dueDate.title,
  date: schema.dueDate.date,
  repeat: schema.dueDate.repeat,
  amountCents: schema.dueDate.amountCents,
  reminderDays: schema.dueDate.reminderDays,
  accountId: schema.account.id,
  accountName: schema.account.name,
};

function ownDueDate(userId: string, id: string) {
  return and(eq(schema.dueDate.id, id), eq(schema.dueDate.userId, userId));
}

/** The user's Due Dates matching `where`, in creation order, with their Accounts. */
async function dueDatesWhere(db: Database, userId: string, where?: SQL) {
  const rows = await db
    .select(dueDateColumns)
    .from(schema.dueDate)
    .leftJoin(schema.account, eq(schema.account.id, schema.dueDate.accountId))
    .where(and(eq(schema.dueDate.userId, userId), where))
    .orderBy(asc(schema.dueDate.seq));
  return rows.map(({ accountId, accountName, ...row }) => ({
    ...row,
    account: accountId === null || accountName === null ? null : { id: accountId, name: accountName },
  }));
}

/** A Due Date as the API gives it: with its next date and Due status on `today`. */
function onToday(dueDate: Omit<DueDate, "nextDate" | "status">, today: string): DueDate {
  return { ...dueDate, nextDate: nextDueDateOccurrence(dueDate, today) ?? null, status: dueDateStatus(dueDate, today) };
}

/**
 * The user's Due Dates, those with an occurrence still to come first, soonest first, then those without; each in the
 * order they were added within that.
 */
export async function listDueDates(db: Database, userId: string): Promise<DueDate[]> {
  const { today } = await effectivePreferences(db, userId);
  const dueDates = (await dueDatesWhere(db, userId)).map((dueDate) => onToday(dueDate, today));
  // A stable sort, so the creation order breaks ties.
  return dueDates.sort((a, b) => {
    if (a.nextDate === null || b.nextDate === null) return Number(a.nextDate === null) - Number(b.nextDate === null);
    return a.nextDate.localeCompare(b.nextDate);
  });
}

/** One of the user's Due Dates, or undefined if they have no such Due Date. */
async function getDueDate(db: Database, userId: string, id: string): Promise<DueDate | undefined> {
  if (!isId(id)) return undefined;
  const [dueDate] = await dueDatesWhere(db, userId, eq(schema.dueDate.id, id));
  return dueDate && onToday(dueDate, (await effectivePreferences(db, userId)).today);
}

/** Each occurrence of the user's Due Dates from today to `UPCOMING_DUE_DATE_DAYS` ahead, soonest first. */
export async function listUpcomingDueDates(db: Database, userId: string): Promise<UpcomingDueDate[]> {
  const { today } = await effectivePreferences(db, userId);
  const until = addDays(today, UPCOMING_DUE_DATE_DAYS);
  const occurrences = (await dueDatesWhere(db, userId)).flatMap((dueDate) =>
    dueDateOccurrences(dueDate, today, until).map((date) => ({
      dueDateId: dueDate.id,
      title: dueDate.title,
      date,
      amountCents: dueDate.amountCents,
      account: dueDate.account,
      status: dueDateOccurrenceStatus(dueDate, date, today),
    })),
  );
  // A stable sort: a Due Date occurs once a day, so those on the same day stay in the order they were added.
  return occurrences.sort((a, b) => a.date.localeCompare(b.date));
}

/** Whether `accountId`, if given, is one of the user's Accounts. */
async function ownsAccount(db: Database, userId: string, accountId: string | null | undefined) {
  if (accountId === null || accountId === undefined) return true;
  const [row] = await db
    .select({ id: schema.account.id })
    .from(schema.account)
    .where(and(eq(schema.account.id, accountId), eq(schema.account.userId, userId)));
  return row !== undefined;
}

/**
 * Adds a Due Date for the user and schedules its Reminders: 3 days before each occurrence unless `input` says
 * otherwise.
 */
export async function createDueDate(
  db: Database,
  userId: string,
  { reminderDays = DEFAULT_DUE_DATE_REMINDER_DAYS, ...input }: DueDateCreate,
): Promise<DueDate | DueDateFailure> {
  if (!(await ownsAccount(db, userId, input.accountId))) return { error: "account_not_found" };
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(schema.dueDate)
      .values({ userId, ...input, reminderDays })
      .returning({ id: schema.dueDate.id });
    await scheduleDueDateReminders(tx, userId, { dueDateIds: [row!.id] });
    return row!.id;
  });
  return (await getDueDate(db, userId, id))!;
}

/** Saves the changes in `update` to one of the user's Due Dates, and schedules its Reminders again for what it is now. */
export async function updateDueDate(
  db: Database,
  userId: string,
  id: string,
  update: DueDateUpdate,
): Promise<DueDate | DueDateFailure> {
  const current = await getDueDate(db, userId, id);
  if (!current) return { error: "not_found" };
  if (!(await ownsAccount(db, userId, update.accountId))) return { error: "account_not_found" };
  if (Object.keys(update).length > 0) {
    await db.transaction(async (tx) => {
      await tx.update(schema.dueDate).set(update).where(ownDueDate(userId, id));
      await scheduleDueDateReminders(tx, userId, { dueDateIds: [id] });
    });
  }
  return (await getDueDate(db, userId, id)) ?? { error: "not_found" };
}

/** Deletes one of the user's Due Dates, and with it the Reminders it has yet to send. */
export async function deleteDueDate(db: Database, userId: string, id: string): Promise<{ deleted: true } | DueDateFailure> {
  const deleted = await db.delete(schema.dueDate).where(ownDueDate(userId, id)).returning({ id: schema.dueDate.id });
  return deleted.length > 0 ? { deleted: true } : { error: "not_found" };
}

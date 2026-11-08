import { schema, type Database } from "@adulting/database";
import {
  DEFAULT_DUE_DATE_REMINDER_DAYS,
  addDays,
  dueDateOccurrenceStatus,
  dueDateOccurrences,
  dueDateOverdueDates,
  dueDateShownDates,
  dueDateStatus,
  isDueDatePaid,
  nextDueDateOccurrence,
  type DueDateRepeat,
  type DueSoonOrOverdue,
} from "@adulting/shared";
import type { DueDateCreate, DueDateUpdate } from "@adulting/validation";
import { and, asc, eq, type SQL } from "drizzle-orm";
import { withPaidDates } from "./due-date-paid-dates";
import { scheduleDueDateReminders } from "./due-date-reminders";
import { effectivePreferences } from "./effective-preferences";
import { isId } from "./id-param";

/** An Account a Due Date is for, by name. */
type NamedAccount = { id: string; name: string };

/** The expense Category a Due Date is for, by name, and whether it's since been archived (it stays set if so). */
type DueDateCategory = { id: string; name: string; archived: boolean };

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

/** One date of a Due Date: whether the user marked it paid, and its own Due status today. */
export type DueDateOnDate = { date: string; paid: boolean; status: DueSoonOrOverdue | null };

/** One occurrence of a Due Date still to come. */
export type UpcomingDueDate = {
  dueDateId: string;
  title: string;
  date: string;
  amountCents: number | null;
  account: NamedAccount | null;
  /** Whether the user marked this date paid. */
  paid: boolean;
  /** This date's own Due status today; null when it's neither Due Soon nor Overdue, as when it's marked paid. */
  status: DueSoonOrOverdue | null;
};

/**
 * Why a change to a Due Date didn't happen. Another user's Due Dates, Accounts and Categories are "not found"; an
 * income Category, or an archived one newly set, is refused.
 */
export type DueDateFailure =
  | { error: "not_found" }
  | { error: "account_not_found" }
  | { error: "category_not_found" }
  | { error: "category_not_expense" }
  | { error: "category_archived" }
  | { error: "not_due_on_date" };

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
  categoryId: schema.category.id,
  categoryName: schema.category.name,
  categoryArchivedAt: schema.category.archivedAt,
};

function ownDueDate(userId: string, id: string) {
  return and(eq(schema.dueDate.id, id), eq(schema.dueDate.userId, userId));
}

/** The user's Due Dates matching `where`, in creation order, with their Accounts, Categories and the dates marked paid. */
async function dueDatesWhere(db: Database, userId: string, where?: SQL) {
  const rows = await db
    .select(dueDateColumns)
    .from(schema.dueDate)
    .leftJoin(schema.account, eq(schema.account.id, schema.dueDate.accountId))
    .leftJoin(schema.category, eq(schema.category.id, schema.dueDate.categoryId))
    .where(and(eq(schema.dueDate.userId, userId), where))
    .orderBy(asc(schema.dueDate.seq));
  return withPaidDates(
    db,
    rows.map(({ accountId, accountName, categoryId, categoryName, categoryArchivedAt, ...row }) => ({
      ...row,
      account: accountId === null || accountName === null ? null : { id: accountId, name: accountName },
      category:
        categoryId === null || categoryName === null
          ? null
          : { id: categoryId, name: categoryName, archived: categoryArchivedAt !== null },
    })),
  );
}

/** A Due Date as loaded, before it's given on a day. */
type LoadedDueDate = Awaited<ReturnType<typeof dueDatesWhere>>[number];

/** One date of `dueDate` on `today`: whether it's marked paid, and its own Due status. */
function onDate(dueDate: LoadedDueDate, date: string, today: string): DueDateOnDate {
  return { date, paid: isDueDatePaid(dueDate, date), status: dueDateOccurrenceStatus(dueDate, date, today) };
}

/**
 * A Due Date as the API gives it on `today`: with its next date, its Overdue dates, its Due status and the dates shown
 * to mark paid. What it's tracked from and its paid dates stay inside.
 */
function dueDateAsOf(dueDate: LoadedDueDate, today: string): DueDate {
  const { id, title, date, repeat, amountCents, account, category, reminderDays, autopay } = dueDate;
  return {
    id,
    title,
    date,
    repeat,
    amountCents,
    account,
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
export async function listDueDates(db: Database, userId: string): Promise<DueDate[]> {
  const { today } = await effectivePreferences(db, userId);
  const dueDates = (await dueDatesWhere(db, userId)).map((dueDate) => dueDateAsOf(dueDate, today));
  // A stable sort, so the creation order breaks ties.
  return dueDates.sort((a, b) => {
    const overdue = Number(b.status === "overdue") - Number(a.status === "overdue");
    if (overdue !== 0 || a.status === "overdue") return overdue;
    if (a.nextDate === null || b.nextDate === null) return Number(a.nextDate === null) - Number(b.nextDate === null);
    return a.nextDate.localeCompare(b.nextDate);
  });
}

/** One of the user's Due Dates, or undefined if they have no such Due Date. */
async function getDueDate(db: Database, userId: string, id: string): Promise<DueDate | undefined> {
  if (!isId(id)) return undefined;
  const [dueDate] = await dueDatesWhere(db, userId, eq(schema.dueDate.id, id));
  return dueDate && dueDateAsOf(dueDate, (await effectivePreferences(db, userId)).today);
}

/** Each occurrence of the user's Due Dates from today to `UPCOMING_DUE_DATE_DAYS` ahead, soonest first. */
export async function listUpcomingDueDates(db: Database, userId: string): Promise<UpcomingDueDate[]> {
  const { today } = await effectivePreferences(db, userId);
  const until = addDays(today, UPCOMING_DUE_DATE_DAYS);
  const occurrences = (await dueDatesWhere(db, userId)).flatMap((dueDate) =>
    dueDateOccurrences(dueDate, today, until).map((date) => ({
      dueDateId: dueDate.id,
      title: dueDate.title,
      amountCents: dueDate.amountCents,
      account: dueDate.account,
      ...onDate(dueDate, date, today),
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
 * Why `categoryId`, if given, can't be set on one of the user's Due Dates: it must be one of their expense Categories,
 * and an active one unless it's the Due Date's `currentCategoryId` already, which an archived one keeps.
 */
async function categoryRefusal(
  db: Database,
  userId: string,
  categoryId: string | null | undefined,
  currentCategoryId?: string,
): Promise<DueDateFailure | undefined> {
  if (categoryId === null || categoryId === undefined) return undefined;
  const [category] = await db
    .select({ type: schema.category.type, archivedAt: schema.category.archivedAt })
    .from(schema.category)
    .where(and(eq(schema.category.id, categoryId), eq(schema.category.userId, userId)));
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
  userId: string,
  { reminderDays = DEFAULT_DUE_DATE_REMINDER_DAYS, ...input }: DueDateCreate,
): Promise<DueDate | DueDateFailure> {
  if (!(await ownsAccount(db, userId, input.accountId))) return { error: "account_not_found" };
  const refused = await categoryRefusal(db, userId, input.categoryId);
  if (refused) return refused;
  const { today } = await effectivePreferences(db, userId);
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(schema.dueDate)
      .values({ userId, ...input, reminderDays, trackedSince: today })
      .returning({ id: schema.dueDate.id });
    await scheduleDueDateReminders(tx, userId, { dueDateIds: [row!.id] });
    return row!.id;
  });
  return (await getDueDate(db, userId, id))!;
}

/**
 * Saves the changes in `update` to one of the user's Due Dates, and schedules its Reminders again for what it is now.
 * Turning Autopay off tracks its dates from today, so only those from today on can be Overdue.
 */
export async function updateDueDate(
  db: Database,
  userId: string,
  id: string,
  update: DueDateUpdate,
): Promise<DueDate | DueDateFailure> {
  const current = await getDueDate(db, userId, id);
  if (!current) return { error: "not_found" };
  if (!(await ownsAccount(db, userId, update.accountId))) return { error: "account_not_found" };
  const refused = await categoryRefusal(db, userId, update.categoryId, current.category?.id);
  if (refused) return refused;
  if (Object.keys(update).length > 0) {
    const autopayOff = current.autopay && update.autopay === false;
    const trackedSince = autopayOff ? { trackedSince: (await effectivePreferences(db, userId)).today } : {};
    await db.transaction(async (tx) => {
      await tx
        .update(schema.dueDate)
        .set({ ...update, ...trackedSince })
        .where(ownDueDate(userId, id));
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

/**
 * Marks one date of one of the user's Due Dates paid, or with `paid` false undoes that: today's, a future one or a
 * past one, as long as the Due Date falls on it. It never creates a Transaction, and its schedule stays; its Overdue
 * Reminders are scheduled again, so a date marked paid isn't sent one and one undone is.
 */
export async function setDueDatePaid(
  db: Database,
  userId: string,
  id: string,
  date: string,
  paid: boolean,
): Promise<DueDate | DueDateFailure> {
  const current = await getDueDate(db, userId, id);
  if (!current) return { error: "not_found" };
  if (dueDateOccurrences(current, date, date).length === 0) return { error: "not_due_on_date" };
  await db.transaction(async (tx) => {
    if (paid) {
      await tx.insert(schema.dueDatePaidDate).values({ dueDateId: id, date }).onConflictDoNothing();
    } else {
      await tx
        .delete(schema.dueDatePaidDate)
        .where(and(eq(schema.dueDatePaidDate.dueDateId, id), eq(schema.dueDatePaidDate.date, date)));
    }
    await scheduleDueDateReminders(tx, userId, { dueDateIds: [id] });
  });
  return (await getDueDate(db, userId, id)) ?? { error: "not_found" };
}

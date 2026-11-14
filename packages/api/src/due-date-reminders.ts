import { schema } from "@adulting/database";
import {
  addDays,
  dueDateAutopayReminder,
  dueDateAutopayReminderSends,
  dueDateOccurrences,
  dueDateOverdueReminder,
  dueDateOverdueReminderSends,
  dueDateReminder,
  dueDateReminderKey,
  dueDateReminderSends,
  dueDateOccurrenceStatus,
  isDueDatePaid,
  sendsOnlyOnTheDay,
  withDefaults,
  type ReminderText,
  type TrackedRemindedDueDate,
} from "@adulting/shared";
import { and, eq, inArray, type SQL } from "drizzle-orm";
import { withPaidDates } from "./due-date-paid-dates";
import { effectivePreferences } from "./effective-preferences";
import { householdOf } from "./households";
import { scheduleSends } from "./reminder-schedule";
import type { ReminderSource } from "./reminder-source";
import type { Writer } from "./writer";

/** A Due Date as its Reminders need it: its schedule, what they say, and what their status needs. */
type DueDateForReminders = TrackedRemindedDueDate & {
  createdAt: Date;
  title: string;
  amountCents: number | null;
  accountName: string | null;
};

/** The Due Dates matching `where`, with what their Reminders need, the dates marked paid among it. */
async function remindedDueDates(db: Writer, where: SQL | undefined): Promise<DueDateForReminders[]> {
  const rows = await db
    .select({
      id: schema.dueDate.id,
      title: schema.dueDate.title,
      date: schema.dueDate.date,
      repeat: schema.dueDate.repeat,
      amountCents: schema.dueDate.amountCents,
      reminderDays: schema.dueDate.reminderDays,
      autopay: schema.dueDate.autopay,
      trackedSince: schema.dueDate.trackedSince,
      createdAt: schema.dueDate.createdAt,
      accountName: schema.account.name,
    })
    .from(schema.dueDate)
    .leftJoin(schema.account, eq(schema.account.id, schema.dueDate.accountId))
    .where(where);
  return withPaidDates(db, rows);
}

/**
 * What the send `deliveryKey` of `dueDate` says, or undefined once it's withdrawn: once the Due Date no longer falls
 * due on its date; for an Overdue Reminder, also once the date can't be Overdue (it's marked paid, the Due Date has
 * Autopay, or the date is before it's tracked from); for an Autopay Reminder, also once the date is marked paid or
 * Autopay is turned off; and for the one before, also once the date is marked paid or only the Autopay one is sent
 * (see `sendsOnlyOnTheDay`).
 */
function dueDateReminderText(dueDate: DueDateForReminders, deliveryKey: string): ReminderText | undefined {
  const key = dueDateReminderKey(deliveryKey);
  if (key === undefined) return undefined;
  const { occurrence, kind } = key;
  if (kind === "overdue") {
    // The day after its date, the date is Overdue unless one of those has happened.
    const status = dueDateOccurrenceStatus(dueDate, occurrence, addDays(occurrence, 1));
    return status === "overdue" ? dueDateOverdueReminder(dueDate, occurrence) : undefined;
  }
  if (dueDateOccurrences(dueDate, occurrence, occurrence).length === 0) return undefined;
  if (kind === "autopay") {
    return dueDate.autopay && !isDueDatePaid(dueDate, occurrence) ? dueDateAutopayReminder(dueDate, occurrence) : undefined;
  }
  return sendsOnlyOnTheDay(dueDate) || isDueDatePaid(dueDate, occurrence) ? undefined : dueDateReminder(dueDate, occurrence);
}

/**
 * Due Dates, as a Reminder Source. Each keeps one send ahead before its dates, one after for its Overdue Reminders,
 * and one on them for its Autopay Reminders: sending one schedules the next occurrence's.
 */
export const dueDateReminderSource: ReminderSource = {
  column: "dueDateId",
  kind: "Due date",
  emailsOn: (preferences) => withDefaults(preferences).dueDateReminderEmails,
  load: async (db, ids) =>
    new Map(
      (await remindedDueDates(db, inArray(schema.dueDate.id, ids))).map((dueDate) => [
        dueDate.id,
        {
          link: `/finance/due-dates#due-date-${dueDate.id}`,
          text: (deliveryKey) => dueDateReminderText(dueDate, deliveryKey),
        },
      ]),
    ),
  afterSent: async (tx, ids) => {
    const households = await tx
      .selectDistinct({ id: schema.dueDate.householdId })
      .from(schema.dueDate)
      .where(inArray(schema.dueDate.id, ids));
    for (const { id } of households) await scheduleDueDateReminders(tx, id, { dueDateIds: ids });
  },
  // A Reminder shows the status of the date it's about, not its Due Date's.
  dueStatuses: async (db, userId, ids) => {
    const household = await householdOf(db, userId);
    if (!household) return () => null;
    const dueDates = await remindedDueDates(db, and(eq(schema.dueDate.householdId, household.id), inArray(schema.dueDate.id, ids)));
    if (dueDates.length === 0) return () => null;
    const { today } = await effectivePreferences(db, userId);
    const byId = new Map(dueDates.map((dueDate) => [dueDate.id, dueDate]));
    return (id, deliveryKey) => {
      const dueDate = byId.get(id);
      const key = dueDateReminderKey(deliveryKey);
      return dueDate === undefined || key === undefined ? null : dueDateOccurrenceStatus(dueDate, key.occurrence, today);
    };
  },
};

/**
 * Works out the sends of some of the Household's Due Dates again, or every one, for everyone in it, each at their own
 * time, after they or someone's preferences change, a date is marked paid or that's undone, or a sweep sends one of their Reminders: the ones before each date
 * (see `dueDateReminderSends`), the Overdue ones after (see `dueDateOverdueReminderSends`), and the Autopay ones on
 * each (see `dueDateAutopayReminderSends`). An occurrence already
 * reminded of is passed over, so it isn't sent twice and the one after is scheduled. A pending send a Due Date no longer makes is
 * dropped, unless it's already due for an occurrence the Due Date still has (sweeps were missed until it passed), so
 * the next sweep catches it up; one it still makes moves to its new time. Deleting a Due Date deletes its sends with
 * it.
 */
export async function scheduleDueDateReminders(db: Writer, householdId: string, which: { dueDateIds: string[] } | "all") {
  const dueDates = await remindedDueDates(
    db,
    and(
      eq(schema.dueDate.householdId, householdId),
      which === "all" ? undefined : inArray(schema.dueDate.id, which.dueDateIds),
    ),
  );
  await scheduleSends(db, householdId, {
    column: "dueDateId",
    records: dueDates,
    sendsFor: (dueDate, { preferences }, { now, dueAfter, sent }) => {
      const options = { now, timeZone: preferences.timeZone, sendTime: preferences.reminderSendTime, sent, dueAfter };
      return [
        ...dueDateReminderSends(dueDate, options),
        ...dueDateOverdueReminderSends(dueDate, options),
        ...dueDateAutopayReminderSends(dueDate, options),
      ];
    },
    catchesUp: true,
    // Kept for an occurrence the Due Date still has, so the next sweep catches it up.
    keepsDue: (row, dueDate) => dueDateReminderText(dueDate, row.deliveryKey) !== undefined,
    movesDue: true,
    passesOverDueBeforeJoining: false,
  });
}

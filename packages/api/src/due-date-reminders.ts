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
import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { withPaidDates } from "./due-date-paid-dates";
import { effectivePreferences } from "./effective-preferences";
import { householdOf } from "./households";
import { dueAfterFor, reminderRecipients, recipientKey } from "./reminder-recipients";
import type { ReminderSource } from "./reminder-source";
import type { Writer } from "./writer";

const delivery = schema.reminderDelivery;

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
  if (dueDates.length === 0) return;
  const recipients = await reminderRecipients(db, householdId);
  const existing = await db
    .select({
      id: delivery.id,
      userId: delivery.userId,
      deliveryKey: delivery.deliveryKey,
      dueDateId: delivery.dueDateId,
      sendAt: delivery.sendAt,
      sentAt: delivery.sentAt,
    })
    .from(delivery)
    .where(
      inArray(
        delivery.dueDateId,
        dueDates.map((dueDate) => dueDate.id),
      ),
    );
  const now = new Date();
  const sends = recipients.flatMap((recipient) => {
    const { userId, preferences } = recipient;
    const options = {
      now,
      timeZone: preferences.timeZone,
      sendTime: preferences.reminderSendTime,
      sent: new Set(existing.flatMap((row) => (row.sentAt !== null && row.userId === userId ? [row.deliveryKey] : []))),
    };
    return dueDates.flatMap((dueDate) => {
      const its = { ...options, dueAfter: dueAfterFor(recipient, dueDate) };
      return [
        ...dueDateReminderSends(dueDate, its),
        ...dueDateOverdueReminderSends(dueDate, its),
        ...dueDateAutopayReminderSends(dueDate, its),
      ].map(({ deliveryKey, sendAt }) => ({ userId, householdId, dueDateId: dueDate.id, deliveryKey, sendAt }));
    });
  });

  const keys = new Set(sends.map((send) => recipientKey(send.userId, send.deliveryKey)));
  const members = new Set(recipients.map((recipient) => recipient.userId));
  const dropped = existing.filter((row) => {
    if (row.sentAt !== null || keys.has(recipientKey(row.userId, row.deliveryKey))) return false;
    if (!members.has(row.userId)) return true;
    const dueDate = dueDates.find((each) => each.id === row.dueDateId);
    return !(row.sendAt <= now && dueDate !== undefined && dueDateReminderText(dueDate, row.deliveryKey) !== undefined);
  });
  if (dropped.length > 0) {
    // One a sweep has sent since is kept.
    await db.delete(delivery).where(
      and(
        inArray(
          delivery.id,
          dropped.map((row) => row.id),
        ),
        isNull(delivery.sentAt),
      ),
    );
  }
  if (sends.length > 0) {
    await db
      .insert(delivery)
      .values(sends)
      .onConflictDoUpdate({
        target: [delivery.deliveryKey, delivery.userId],
        set: { sendAt: sql`excluded.send_at` },
        setWhere: isNull(delivery.sentAt),
      });
  }
}

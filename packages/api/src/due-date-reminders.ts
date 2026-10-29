import { schema } from "@adulting/database";
import {
  DEFAULT_DUE_DATE_REMINDER_EMAILS,
  DEFAULT_REMINDER_SEND_TIME,
  dueDateOccurrences,
  dueDateReminder,
  dueDateReminderOccurrence,
  dueDateReminderSends,
  type RemindedDueDate,
  type ReminderText,
} from "@adulting/shared";
import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import type { ReminderSource } from "./reminder-source";
import type { Writer } from "./writer";

const delivery = schema.reminderDelivery;

/** A Due Date as its Reminders need it: its schedule, whose it is, and what they say. */
type DueDateForReminders = RemindedDueDate & {
  userId: string;
  title: string;
  amountCents: number | null;
  accountName: string | null;
};

/** The Due Dates matching `where`, with what their Reminders need. */
function remindedDueDates(db: Writer, where: SQL | undefined): Promise<DueDateForReminders[]> {
  return db
    .select({
      id: schema.dueDate.id,
      userId: schema.dueDate.userId,
      title: schema.dueDate.title,
      date: schema.dueDate.date,
      repeat: schema.dueDate.repeat,
      amountCents: schema.dueDate.amountCents,
      reminderDays: schema.dueDate.reminderDays,
      accountName: schema.account.name,
    })
    .from(schema.dueDate)
    .leftJoin(schema.account, eq(schema.account.id, schema.dueDate.accountId))
    .where(where);
}

/** What the send `deliveryKey` of `dueDate` says, or undefined once the Due Date no longer falls due on its date. */
function dueDateReminderText(dueDate: DueDateForReminders, deliveryKey: string): ReminderText | undefined {
  const occurrence = dueDateReminderOccurrence(deliveryKey);
  if (occurrence === undefined || dueDateOccurrences(dueDate, occurrence, occurrence).length === 0) return undefined;
  return dueDateReminder(dueDate, occurrence);
}

/** Due Dates, as a Reminder Source. Each keeps one send ahead: sending one schedules its next occurrence's. */
export const dueDateReminderSource: ReminderSource = {
  column: "dueDateId",
  kind: "Due date",
  emailsOn: (preferences) => preferences?.dueDateReminderEmails ?? DEFAULT_DUE_DATE_REMINDER_EMAILS,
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
  afterSent: (tx, userId, ids) => scheduleDueDateReminders(tx, userId, { dueDateIds: ids }),
};

/**
 * Works out the sends of some of the user's Due Dates again, or every one, after they or the user's preferences
 * change, or a sweep sends one of their Reminders (see `dueDateReminderSends`). An occurrence already reminded of is
 * passed over, so it isn't sent twice and the one after is scheduled. A pending send a Due Date no longer makes is
 * dropped, unless it's already due for an occurrence the Due Date still has (sweeps were missed until it passed), so
 * the next sweep catches it up; one it still makes moves to its new time. Deleting a Due Date deletes its sends with
 * it.
 */
export async function scheduleDueDateReminders(db: Writer, userId: string, which: { dueDateIds: string[] } | "all") {
  const dueDates = await remindedDueDates(
    db,
    and(
      eq(schema.dueDate.userId, userId),
      which === "all" ? undefined : inArray(schema.dueDate.id, which.dueDateIds),
    ),
  );
  if (dueDates.length === 0) return;
  const [preferences] = await db
    .select({ timeZone: schema.userPreferences.timeZone, reminderSendTime: schema.userPreferences.reminderSendTime })
    .from(schema.userPreferences)
    .where(eq(schema.userPreferences.userId, userId));
  const existing = await db
    .select({
      id: delivery.id,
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
  const options = {
    now,
    timeZone: preferences?.timeZone ?? "UTC",
    sendTime: preferences?.reminderSendTime ?? DEFAULT_REMINDER_SEND_TIME,
    sent: new Set(existing.flatMap((row) => (row.sentAt === null ? [] : [row.deliveryKey]))),
  };
  const sends = dueDates.flatMap((dueDate) =>
    dueDateReminderSends(dueDate, options).map(({ deliveryKey, sendAt }) => ({ userId, dueDateId: dueDate.id, deliveryKey, sendAt })),
  );

  const keys = new Set(sends.map((send) => send.deliveryKey));
  const dropped = existing.filter((row) => {
    if (row.sentAt !== null || keys.has(row.deliveryKey)) return false;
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
        target: delivery.deliveryKey,
        set: { sendAt: sql`excluded.send_at` },
        setWhere: isNull(delivery.sentAt),
      });
  }
}

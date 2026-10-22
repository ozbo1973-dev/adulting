import { schema, type Database } from "@adulting/database";
import { appointmentReminder, appointmentReminderSends } from "@adulting/shared";
import type { ReminderUpdate } from "@adulting/validation";
import { and, asc, count, desc, eq, inArray, isNull, lte, notInArray } from "drizzle-orm";
import { isId } from "./id-param";

/** A Reminder sent to the user in the app. */
export type Reminder = {
  id: string;
  title: string;
  body: string;
  /** ISO 8601, in UTC. */
  sentAt: string;
  read: boolean;
};

/** The database, or a transaction in it. */
type Writer = Database | Parameters<Parameters<Database["transaction"]>[0]>[0];

const delivery = schema.reminderDelivery;

/**
 * Works out the sends of one of the user's Appointments again, after it's added or changed: one per Reminder it
 * has, none once it's cancelled or done. A pending send it no longer makes is dropped; a sent one is kept, so it
 * isn't sent twice. A send already due when it's saved is left out, as the time to remind of it has passed. Deleting
 * an Appointment deletes its sends with it.
 */
export async function scheduleAppointmentReminders(db: Writer, userId: string, appointmentId: string) {
  const [appointment] = await db
    .select({
      startsAt: schema.appointment.startsAt,
      reminderMinutes: schema.appointment.reminderMinutes,
      cancelledAt: schema.appointment.cancelledAt,
      doneAt: schema.appointment.doneAt,
    })
    .from(schema.appointment)
    .where(and(eq(schema.appointment.id, appointmentId), eq(schema.appointment.userId, userId)));
  const sends =
    appointment && appointment.cancelledAt === null && appointment.doneAt === null
      ? appointmentReminderSends({ id: appointmentId, ...appointment })
      : [];
  const keys = sends.map((send) => send.deliveryKey);
  await db
    .delete(delivery)
    .where(
      and(
        eq(delivery.appointmentId, appointmentId),
        isNull(delivery.sentAt),
        keys.length === 0 ? undefined : notInArray(delivery.deliveryKey, keys),
      ),
    );
  const now = new Date();
  const toSend = sends.filter((send) => send.sendAt > now);
  if (toSend.length > 0) {
    await db
      .insert(delivery)
      .values(toSend.map((send) => ({ userId, appointmentId, ...send })))
      .onConflictDoNothing({ target: delivery.deliveryKey });
  }
}

/** How many sends one sweep claims at a time. */
const SWEEP_BATCH = 100;

/**
 * Sends every Reminder that's due, in the app: each send whose time has passed and that no sweep has sent yet,
 * however long ago it was due, so a sweep that didn't run is caught up by the next. Sends are claimed in batches,
 * each in a transaction with the Reminders it creates; a sweep skips sends another has locked (`SKIP LOCKED`), so
 * sweeps running at once never send one twice.
 */
export async function sweepReminders(db: Database): Promise<{ sent: number }> {
  const now = new Date();
  let sent = 0;
  for (;;) {
    const batch = await db.transaction((tx) => sendBatch(tx, now));
    sent += batch.sent;
    if (batch.claimed < SWEEP_BATCH) return { sent };
  }
}

/** Claims up to a batch of the sends due at `now` and creates their Reminders. */
async function sendBatch(tx: Writer, now: Date) {
  const due = tx
    .select({ id: delivery.id })
    .from(delivery)
    .where(and(isNull(delivery.sentAt), lte(delivery.sendAt, now)))
    .orderBy(asc(delivery.sendAt), asc(delivery.id))
    .limit(SWEEP_BATCH)
    .for("update", { skipLocked: true });
  const claimed = await tx
    .update(delivery)
    .set({ sentAt: now })
    .where(inArray(delivery.id, due))
    .returning({
      userId: delivery.userId,
      deliveryKey: delivery.deliveryKey,
      appointmentId: delivery.appointmentId,
      sendAt: delivery.sendAt,
    });
  if (claimed.length === 0) return { claimed: 0, sent: 0 };
  // Created in the order they were due, which the inbox lists them in (RETURNING keeps no order).
  claimed.sort((a, b) => a.sendAt.getTime() - b.sendAt.getTime() || a.deliveryKey.localeCompare(b.deliveryKey));

  const appointmentIds = claimed.flatMap((send) => (send.appointmentId === null ? [] : [send.appointmentId]));
  const appointments = await tx
    .select({
      id: schema.appointment.id,
      title: schema.appointment.title,
      date: schema.appointment.date,
      time: schema.appointment.time,
      timeZone: schema.appointment.timeZone,
      location: schema.appointment.location,
      userTimeZone: schema.userPreferences.timeZone,
    })
    .from(schema.appointment)
    .leftJoin(schema.userPreferences, eq(schema.userPreferences.userId, schema.appointment.userId))
    // One cancelled or marked done after its send was claimed, but before its delete could take it, isn't reminded of.
    .where(
      and(
        inArray(schema.appointment.id, appointmentIds),
        isNull(schema.appointment.cancelledAt),
        isNull(schema.appointment.doneAt),
      ),
    );
  const reminders = claimed.flatMap(({ userId, deliveryKey, appointmentId }) => {
    const appointment = appointments.find((each) => each.id === appointmentId);
    if (!appointment) return [];
    // Postgres gives the time as "HH:MM:SS"; Appointments are to the minute.
    const text = appointmentReminder({ ...appointment, time: appointment.time.slice(0, 5) }, appointment.userTimeZone);
    return [{ userId, deliveryKey, ...text, createdAt: now }];
  });
  if (reminders.length === 0) return { claimed: claimed.length, sent: 0 };
  // A Reminder already created for a delivery is left as it is.
  const created = await tx
    .insert(schema.reminder)
    .values(reminders)
    .onConflictDoNothing({ target: schema.reminder.deliveryKey })
    .returning({ id: schema.reminder.id });
  return { claimed: claimed.length, sent: created.length };
}

const reminderColumns = {
  id: schema.reminder.id,
  title: schema.reminder.title,
  body: schema.reminder.body,
  createdAt: schema.reminder.createdAt,
  readAt: schema.reminder.readAt,
};

function toReminder({ createdAt, readAt, ...row }: { id: string; title: string; body: string; createdAt: Date; readAt: Date | null }): Reminder {
  return { ...row, sentAt: createdAt.toISOString(), read: readAt !== null };
}

function ownReminder(userId: string, id: string) {
  return and(eq(schema.reminder.id, id), eq(schema.reminder.userId, userId));
}

/** The user's Reminders, the latest sent first. */
export async function listReminders(db: Database, userId: string): Promise<Reminder[]> {
  const rows = await db
    .select(reminderColumns)
    .from(schema.reminder)
    .where(eq(schema.reminder.userId, userId))
    .orderBy(desc(schema.reminder.seq));
  return rows.map(toReminder);
}

/** How many of the user's Reminders they haven't read. */
export async function unreadReminderCount(db: Database, userId: string): Promise<number> {
  const [row] = await db
    .select({ count: count() })
    .from(schema.reminder)
    .where(and(eq(schema.reminder.userId, userId), isNull(schema.reminder.readAt)));
  return row?.count ?? 0;
}

/** Marks one of the user's Reminders read or unread, or undefined if they have no such Reminder. */
export async function updateReminder(
  db: Database,
  userId: string,
  id: string,
  { read }: ReminderUpdate,
): Promise<Reminder | undefined> {
  if (!isId(id)) return undefined;
  const [current] = await db.select({ readAt: schema.reminder.readAt }).from(schema.reminder).where(ownReminder(userId, id));
  if (!current) return undefined;
  // Read stays as when it was first read.
  const readAt = read ? (current.readAt ?? new Date()) : null;
  const [row] = await db.update(schema.reminder).set({ readAt }).where(ownReminder(userId, id)).returning(reminderColumns);
  return row && toReminder(row);
}

/** Marks every one of the user's unread Reminders read. */
export async function markAllRemindersRead(db: Database, userId: string) {
  await db
    .update(schema.reminder)
    .set({ readAt: new Date() })
    .where(and(eq(schema.reminder.userId, userId), isNull(schema.reminder.readAt)));
}

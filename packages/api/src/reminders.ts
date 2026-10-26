import { schema, type Database } from "@adulting/database";
import {
  DEFAULT_APPOINTMENT_REMINDER_EMAILS,
  DEFAULT_DUE_DATE_REMINDER_EMAILS,
  DEFAULT_MAINTENANCE_REMINDER_EMAILS,
  appointmentReminder,
  appointmentReminderSends,
  type ReminderText,
} from "@adulting/shared";
import type { ReminderUpdate } from "@adulting/validation";
import { and, asc, count, desc, eq, gt, inArray, isNull, lte, notInArray, or } from "drizzle-orm";
import {
  dueDateReminderText,
  remindedDueDates,
  scheduleDueDateReminders,
  type DueDateForReminders,
} from "./due-date-reminders";
import { isId } from "./id-param";
import { itemReminderText, remindedItems, type RemindedItem } from "./maintenance-reminders";
import {
  isTooLateToEmail,
  reminderEmail,
  reminderEmailIdempotencyKey,
  type ReminderEmailSource,
  type ReminderMailer,
} from "./reminder-email";
import type { Writer } from "./writer";

/** A Reminder sent to the user in the app. */
export type Reminder = {
  id: string;
  title: string;
  body: string;
  /** ISO 8601, in UTC. */
  sentAt: string;
  read: boolean;
};

const delivery = schema.reminderDelivery;

/** Where a delivery's email is; see `reminderEmailStatus`. */
type ReminderEmailStatus = NonNullable<(typeof delivery.$inferSelect)["emailStatus"]>;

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
 * Sends every Reminder that's due, in the app and then by email: each send whose time has passed and that no sweep
 * has sent yet, however long ago it was due, so a sweep that didn't run is caught up by the next. Sends are claimed in
 * batches, each in a transaction with the Reminders it creates; a sweep skips sends another has locked (`SKIP
 * LOCKED`), so sweeps running at once never send one twice. Emails go out after, outside any transaction (see
 * `emailReminders`).
 */
export async function sweepReminders(db: Database, mailer: ReminderMailer): Promise<{ sent: number; emailed: number }> {
  const now = new Date();
  let sent = 0;
  for (;;) {
    const batch = await db.transaction((tx) => sendBatch(tx, now));
    sent += batch.sent;
    if (batch.claimed < SWEEP_BATCH) break;
  }
  return { sent, emailed: await emailReminders(db, mailer, now) };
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
      maintenanceItemId: delivery.maintenanceItemId,
      dueDateId: delivery.dueDateId,
      sendAt: delivery.sendAt,
    });
  if (claimed.length === 0) return { claimed: 0, sent: 0 };
  // Created in the order they were due, which the inbox lists them in (RETURNING keeps no order).
  claimed.sort((a, b) => a.sendAt.getTime() - b.sendAt.getTime() || a.deliveryKey.localeCompare(b.deliveryKey));

  const dueDateIds = claimed.flatMap((send) => (send.dueDateId === null ? [] : [send.dueDateId]));
  const [appointments, items, dueDates] = await Promise.all([
    remindedAppointments(
      tx,
      claimed.flatMap((send) => (send.appointmentId === null ? [] : [send.appointmentId])),
    ),
    remindedItems(
      tx,
      inArray(
        schema.maintenanceItem.id,
        claimed.flatMap((send) => (send.maintenanceItemId === null ? [] : [send.maintenanceItemId])),
      ),
    ),
    remindedDueDates(tx, inArray(schema.dueDate.id, dueDateIds)),
  ]);
  const reminders = claimed.flatMap(({ userId, deliveryKey, appointmentId, maintenanceItemId, dueDateId }) => {
    let text: ReminderText | undefined;
    if (appointmentId !== null) {
      const appointment = appointments.find((each) => each.id === appointmentId);
      // Postgres gives the time as "HH:MM:SS"; Appointments are to the minute.
      text = appointment && appointmentReminder({ ...appointment, time: appointment.time.slice(0, 5) }, appointment.userTimeZone);
    } else if (maintenanceItemId !== null) {
      const item = items.find((each) => each.id === maintenanceItemId);
      text = item && itemReminderText(item, deliveryKey);
    } else if (dueDateId !== null) {
      const dueDate = dueDates.find((each) => each.id === dueDateId);
      text = dueDate && dueDateReminderText(dueDate, deliveryKey);
    }
    return text ? [{ userId, deliveryKey, ...text, createdAt: now }] : [];
  });
  // A Due Date keeps one send ahead: sending one schedules its next occurrence's.
  for (const userId of new Set(dueDates.map((dueDate) => dueDate.userId))) {
    const ids = dueDates.filter((dueDate) => dueDate.userId === userId).map((dueDate) => dueDate.id);
    await scheduleDueDateReminders(tx, userId, { dueDateIds: ids });
  }
  if (reminders.length === 0) return { claimed: claimed.length, sent: 0 };
  // A Reminder already created for a delivery is left as it is.
  const created = await tx
    .insert(schema.reminder)
    .values(reminders)
    .onConflictDoNothing({ target: schema.reminder.deliveryKey })
    .returning({ deliveryKey: schema.reminder.deliveryKey });
  if (created.length > 0) {
    await tx
      .update(delivery)
      .set({ emailStatus: "pending" })
      .where(
        inArray(
          delivery.deliveryKey,
          created.map((each) => each.deliveryKey),
        ),
      );
  }
  return { claimed: claimed.length, sent: created.length };
}

/** The Appointments of claimed sends, with what their Reminders say. */
function remindedAppointments(tx: Writer, ids: string[]) {
  return (
    tx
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
        and(inArray(schema.appointment.id, ids), isNull(schema.appointment.cancelledAt), isNull(schema.appointment.doneAt)),
      )
  );
}

/** How many emails one sweep looks up at a time. */
const EMAIL_BATCH = 100;

/**
 * Emails each Reminder whose email is pending, the soonest due first, and returns how many it sent (see
 * `emailReminder` for those it skips). A send that fails stays pending, so a later sweep retries it until it's sent or
 * late.
 *
 * Nothing is locked while Resend is called, so sweeps running at once may both send an email: its idempotency key,
 * from the delivery key, makes that one email.
 */
async function emailReminders(db: Database, mailer: ReminderMailer, now: Date) {
  let emailed = 0;
  // Pages on (send_at, id), so the sends that failed and stay pending aren't looked up again in this sweep.
  let after: { sendAt: Date; id: string } | undefined;
  for (;;) {
    const pending = await pendingEmails(db, after);
    const items = await remindedItems(
      db,
      inArray(
        schema.maintenanceItem.id,
        pending.flatMap((send) => (send.maintenanceItemId === null ? [] : [send.maintenanceItemId])),
      ),
    );
    const dueDates = await remindedDueDates(
      db,
      inArray(
        schema.dueDate.id,
        pending.flatMap((send) => (send.dueDateId === null ? [] : [send.dueDateId])),
      ),
    );
    for (const send of pending) {
      const item = items.find((each) => each.id === send.maintenanceItemId);
      const dueDate = dueDates.find((each) => each.id === send.dueDateId);
      const status = await emailReminder(mailer, { ...send, item, dueDate }, now);
      if (status === "pending") continue;
      if (status === "sent") emailed += 1;
      // Still pending: another sweep may have settled it meanwhile.
      await db
        .update(delivery)
        .set({ emailStatus: status })
        .where(and(eq(delivery.id, send.id), eq(delivery.emailStatus, "pending")));
    }
    if (pending.length < EMAIL_BATCH) return emailed;
    after = pending.at(-1);
  }
}

/** Up to a batch of the deliveries whose email is pending, after `after` in (send_at, id) order, with what they say. */
function pendingEmails(db: Database, after: { sendAt: Date; id: string } | undefined) {
  return (
    db
      .select({
        id: delivery.id,
        deliveryKey: delivery.deliveryKey,
        sendAt: delivery.sendAt,
        to: schema.user.email,
        title: schema.reminder.title,
        body: schema.reminder.body,
        appointment: {
          id: schema.appointment.id,
          startsAt: schema.appointment.startsAt,
          reminderMinutes: schema.appointment.reminderMinutes,
          cancelledAt: schema.appointment.cancelledAt,
          doneAt: schema.appointment.doneAt,
        },
        maintenanceItemId: delivery.maintenanceItemId,
        dueDateId: delivery.dueDateId,
        appointmentEmails: schema.userPreferences.appointmentReminderEmails,
        maintenanceEmails: schema.userPreferences.maintenanceReminderEmails,
        dueDateEmails: schema.userPreferences.dueDateReminderEmails,
      })
      .from(delivery)
      .innerJoin(schema.reminder, eq(schema.reminder.deliveryKey, delivery.deliveryKey))
      .innerJoin(schema.user, eq(schema.user.id, delivery.userId))
      // A delivery has one source, its Appointment, its Maintenance Item (see `remindedItems`) or its Due Date (see
      // `remindedDueDates`); deleting it deletes its deliveries.
      .leftJoin(schema.appointment, eq(schema.appointment.id, delivery.appointmentId))
      .leftJoin(schema.userPreferences, eq(schema.userPreferences.userId, delivery.userId))
      .where(
        and(
          eq(delivery.emailStatus, "pending"),
          after &&
            or(gt(delivery.sendAt, after.sendAt), and(eq(delivery.sendAt, after.sendAt), gt(delivery.id, after.id))),
        ),
      )
      .orderBy(asc(delivery.sendAt), asc(delivery.id))
      .limit(EMAIL_BATCH)
  );
}

/**
 * Emails one Reminder, or skips it, and returns how its email ended: `sent`; skipped as `late`, more than 24 hours
 * late; as `off`, the user turned its source's emails off; as `withdrawn`, its source no longer sends it, since its
 * in-app Reminder was created (as when an email waits on a retry): its Appointment was cancelled, marked done or
 * moved, its Maintenance Item's Vehicle was archived or the item has a new due point, or its Due Date no longer falls
 * due on that day; or still `pending`, as sending failed, or it was only printed for want of a Resend key, and a later
 * sweep retries it.
 */
async function emailReminder(
  mailer: ReminderMailer,
  send: Awaited<ReturnType<typeof pendingEmails>>[number] & {
    item: RemindedItem | undefined;
    dueDate: DueDateForReminders | undefined;
  },
  now: Date,
): Promise<ReminderEmailStatus> {
  if (isTooLateToEmail(send.sendAt, now)) return "late";
  const { appointment, item, dueDate } = send;
  let source: ReminderEmailSource;
  if (appointment) {
    const stillSent =
      appointment.cancelledAt === null &&
      appointment.doneAt === null &&
      appointmentReminderSends(appointment).some((each) => each.deliveryKey === send.deliveryKey);
    if (!stillSent) return "withdrawn";
    if (!(send.appointmentEmails ?? DEFAULT_APPOINTMENT_REMINDER_EMAILS)) return "off";
    source = { appointmentId: appointment.id };
  } else if (item) {
    if (itemReminderText(item, send.deliveryKey) === undefined) return "withdrawn";
    if (!(send.maintenanceEmails ?? DEFAULT_MAINTENANCE_REMINDER_EMAILS)) return "off";
    source = { maintenanceItemId: item.id, vehicleId: item.vehicleId };
  } else if (dueDate) {
    if (dueDateReminderText(dueDate, send.deliveryKey) === undefined) return "withdrawn";
    if (!(send.dueDateEmails ?? DEFAULT_DUE_DATE_REMINDER_EMAILS)) return "off";
    source = { dueDateId: dueDate.id };
  } else {
    // Its source was deleted, which deletes the delivery too; one deleted mid-sweep is left out.
    return "withdrawn";
  }
  try {
    const result = await mailer.sendEmail(reminderEmail({ ...send, source }, mailer.appUrl), {
      idempotencyKey: reminderEmailIdempotencyKey(send.deliveryKey),
    });
    // Only printed, without a Resend key: it's sent by a sweep once a key is set, if it's not late by then.
    return result === "sent" ? "sent" : "pending";
  } catch (error) {
    console.error(`Reminder email for ${send.deliveryKey} failed; a later sweep retries it.`, error);
    return "pending";
  }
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

/** The latest `limit` of the user's Reminders they haven't read, the latest sent first. */
export async function listUnreadReminders(db: Database, userId: string, limit: number): Promise<Reminder[]> {
  const rows = await db
    .select(reminderColumns)
    .from(schema.reminder)
    .where(and(eq(schema.reminder.userId, userId), isNull(schema.reminder.readAt)))
    .orderBy(desc(schema.reminder.seq))
    .limit(limit);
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

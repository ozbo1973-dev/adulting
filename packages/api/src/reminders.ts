import { schema, type Database } from "@adulting/database";
import { maintenanceReminderKind, type MaintenanceReminderKind } from "@adulting/shared";
import type { ReminderUpdate } from "@adulting/validation";
import { and, asc, count, desc, eq, getTableColumns, gt, inArray, isNull, lte, or } from "drizzle-orm";
import { appointmentReminderSource } from "./appointment-reminders";
import { dueDateReminderSource } from "./due-date-reminders";
import { isId } from "./id-param";
import { maintenanceReminderSource } from "./maintenance-reminders";
import { isTooLateToEmail, reminderEmail, reminderEmailIdempotencyKey, type ReminderMailer } from "./reminder-email";
import type { RemindedRecord, ReminderPreferences, ReminderSource } from "./reminder-source";
import type { Writer } from "./writer";

/** A Reminder sent to the user in the app. */
export type Reminder = {
  id: string;
  title: string;
  body: string;
  /** ISO 8601, in UTC. */
  sentAt: string;
  read: boolean;
  /** For a Maintenance Item's Reminder, whether it said the item was Due Soon or Overdue; null for any other. */
  dueStatus: MaintenanceReminderKind | null;
};

const delivery = schema.reminderDelivery;

/** Where a delivery's email is; see `reminderEmailStatus`. */
type ReminderEmailStatus = NonNullable<(typeof delivery.$inferSelect)["emailStatus"]>;

/** Every Reminder Source the sweep sends for. */
const REMINDER_SOURCES: ReminderSource[] = [appointmentReminderSource, maintenanceReminderSource, dueDateReminderSource];

/** The `reminder_delivery` columns naming its record, one per Reminder Source (each a nullable id). */
const sourceColumns = Object.fromEntries(REMINDER_SOURCES.map((source) => [source.column, delivery[source.column]])) as Record<
  ReminderSource["column"],
  typeof delivery.appointmentId
>;

type SourcedSend = Record<ReminderSource["column"], string | null>;

/** A send's Reminder Source and the record it's about. */
type Reminded = { source: ReminderSource; record: RemindedRecord };

/**
 * Loads the records of `sends` from each Reminder Source, and returns how to find a send's: its source and record, or
 * undefined once the record's been deleted.
 */
async function loadReminded(db: Writer, sends: SourcedSend[]): Promise<(send: SourcedSend) => Reminded | undefined> {
  const loaded = await Promise.all(
    REMINDER_SOURCES.map(async (source) => {
      const ids = [...new Set(sends.flatMap((send) => send[source.column] ?? []))];
      return { source, records: ids.length === 0 ? new Map<string, RemindedRecord>() : await source.load(db, ids) };
    }),
  );
  return (send: SourcedSend) => {
    for (const { source, records } of loaded) {
      const id = send[source.column];
      if (id === null) continue;
      const record = records.get(id);
      return record && { source, record };
    }
    return undefined;
  };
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

/**
 * Claims up to a batch of the sends due at `now` and creates their Reminders, but not for a send its record no
 * longer calls for: one changed after the send was claimed, before the change could drop it.
 */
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
    .returning({ userId: delivery.userId, deliveryKey: delivery.deliveryKey, sendAt: delivery.sendAt, ...sourceColumns });
  if (claimed.length === 0) return { claimed: 0, sent: 0 };
  // Created in the order they were due, which the inbox lists them in (RETURNING keeps no order).
  claimed.sort((a, b) => a.sendAt.getTime() - b.sendAt.getTime() || a.deliveryKey.localeCompare(b.deliveryKey));

  const findReminded = await loadReminded(tx, claimed);
  const reminders = claimed.flatMap((send) => {
    const text = findReminded(send)?.record.text(send.deliveryKey);
    return text ? [{ userId: send.userId, deliveryKey: send.deliveryKey, ...text, createdAt: now }] : [];
  });
  for (const source of REMINDER_SOURCES) {
    if (!source.afterSent) continue;
    const idsByUser = new Map<string, string[]>();
    for (const send of claimed) {
      const id = send[source.column];
      if (id !== null) idsByUser.set(send.userId, [...(idsByUser.get(send.userId) ?? []), id]);
    }
    for (const [userId, ids] of idsByUser) await source.afterSent(tx, userId, ids);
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
    const findReminded = await loadReminded(db, pending);
    for (const send of pending) {
      const status = await emailReminder(mailer, send, findReminded(send), now);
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
        ...sourceColumns,
        to: schema.user.email,
        title: schema.reminder.title,
        body: schema.reminder.body,
        preferences: getTableColumns(schema.userPreferences),
      })
      .from(delivery)
      .innerJoin(schema.reminder, eq(schema.reminder.deliveryKey, delivery.deliveryKey))
      .innerJoin(schema.user, eq(schema.user.id, delivery.userId))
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
 * late; as `off`, the user turned its source's emails off; as `withdrawn`, its record no longer calls for it, or was
 * deleted, since its in-app Reminder was created (as when an email waits on a retry); or still `pending`, as sending
 * failed, or it was only printed for want of a Resend key, and a later sweep retries it.
 */
async function emailReminder(
  mailer: ReminderMailer,
  send: { deliveryKey: string; sendAt: Date; to: string; title: string; body: string; preferences: ReminderPreferences },
  reminded: Reminded | undefined,
  now: Date,
): Promise<ReminderEmailStatus> {
  if (isTooLateToEmail(send.sendAt, now)) return "late";
  if (!reminded || reminded.record.text(send.deliveryKey) === undefined) return "withdrawn";
  if (!reminded.source.emailsOn(send.preferences)) return "off";
  try {
    const email = reminderEmail({ ...send, link: reminded.record.link, kind: reminded.source.kind }, mailer.appUrl);
    const result = await mailer.sendEmail(email, { idempotencyKey: reminderEmailIdempotencyKey(send.deliveryKey) });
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
  deliveryKey: schema.reminder.deliveryKey,
  createdAt: schema.reminder.createdAt,
  readAt: schema.reminder.readAt,
};

function toReminder({
  createdAt,
  readAt,
  deliveryKey,
  ...row
}: { id: string; title: string; body: string; deliveryKey: string; createdAt: Date; readAt: Date | null }): Reminder {
  return {
    ...row,
    sentAt: createdAt.toISOString(),
    read: readAt !== null,
    dueStatus: maintenanceReminderKind(deliveryKey) ?? null,
  };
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

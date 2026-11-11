import { schema, type Database } from "@adulting/database";
import type { DueSoonOrOverdue } from "@adulting/shared";
import type { ReminderUpdate } from "@adulting/validation";
import { and, asc, count, desc, eq, getTableColumns, gt, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { appointmentReminderSource, scheduleAppointmentReminders } from "./appointment-reminders";
import { dueDateReminderSource, scheduleDueDateReminders } from "./due-date-reminders";
import { isId } from "./id-param";
import { maintenanceReminderSource, scheduleMaintenanceReminders } from "./maintenance-reminders";
import { isTooLateToEmail, reminderEmail, reminderEmailIdempotencyKey, type ReminderMailer } from "./reminder-email";
import type { RemindedRecord, ReminderDueStatus, ReminderPreferences, ReminderSource } from "./reminder-source";
import type { Writer } from "./writer";

/** A Reminder sent to the user in the app. */
export type Reminder = {
  id: string;
  title: string;
  body: string;
  /** ISO 8601, in UTC. */
  sentAt: string;
  read: boolean;
  /**
   * Whether what it's about is Due Soon or Overdue now, not when it was sent: a Maintenance Item, or the date of a
   * Due Date it's about; null when it's neither, or for any other record.
   */
  dueStatus: DueSoonOrOverdue | null;
};

const delivery = schema.reminderDelivery;

/** Where a delivery's email is; see `reminderEmailStatus`. */
type ReminderEmailStatus = NonNullable<(typeof delivery.$inferSelect)["emailStatus"]>;

/** Every Reminder Source the sweep sends for. */
const REMINDER_SOURCES: ReminderSource[] = [appointmentReminderSource, maintenanceReminderSource, dueDateReminderSource];

/**
 * Works out every send of the Household's records again, for each person in it, as a change in who that is needs:
 * someone who's just come in gets only what falls due after they joined.
 */
export async function scheduleHouseholdReminders(tx: Writer, householdId: string) {
  await scheduleAppointmentReminders(tx, householdId, "all");
  await scheduleMaintenanceReminders(tx, householdId, "all", { reading: false });
  await scheduleDueDateReminders(tx, householdId, "all");
}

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
    .returning({
      id: delivery.id,
      userId: delivery.userId,
      householdId: delivery.householdId,
      deliveryKey: delivery.deliveryKey,
      sendAt: delivery.sendAt,
      ...sourceColumns,
    });
  if (claimed.length === 0) return { claimed: 0, sent: 0 };
  // Created in the order they were due, which the inbox lists them in (RETURNING keeps no order).
  claimed.sort((a, b) => a.sendAt.getTime() - b.sendAt.getTime() || a.deliveryKey.localeCompare(b.deliveryKey));

  const findReminded = await loadReminded(tx, claimed);
  const stillIn = await membersOf(tx, claimed);
  const reminders = claimed.flatMap((send) => {
    if (!stillIn(send)) return [];
    const text = findReminded(send)?.record.text(send.deliveryKey, send.userId);
    return text
      ? [{ userId: send.userId, householdId: send.householdId, deliveryKey: send.deliveryKey, ...text, createdAt: now }]
      : [];
  });
  for (const source of REMINDER_SOURCES) {
    if (!source.afterSent) continue;
    const ids = [...new Set(claimed.flatMap((send) => send[source.column] ?? []))];
    if (ids.length > 0) await source.afterSent(tx, ids);
  }
  if (reminders.length === 0) return { claimed: claimed.length, sent: 0 };
  // A Reminder already created for a delivery is left as it is.
  const created = await tx
    .insert(schema.reminder)
    .values(reminders)
    .onConflictDoNothing({ target: [schema.reminder.deliveryKey, schema.reminder.userId] })
    .returning({ deliveryKey: schema.reminder.deliveryKey, userId: schema.reminder.userId });
  if (created.length > 0) {
    const createdFor = new Set(created.map((each) => personalKey(each)));
    await tx
      .update(delivery)
      .set({ emailStatus: "pending" })
      .where(
        inArray(
          delivery.id,
          claimed.filter((send) => createdFor.has(personalKey(send))).map((send) => send.id),
        ),
      );
  }
  return { claimed: claimed.length, sent: created.length };
}

/** A send's identity, one per record, occasion and person. */
function personalKey({ deliveryKey, userId }: { deliveryKey: string; userId: string }) {
  return `${userId}/${deliveryKey}`;
}

/** Tells whether the person a send is for is still in the Household it's for. */
async function membersOf(tx: Writer, sends: { userId: string; householdId: string }[]) {
  const members = await tx
    .select({ userId: schema.householdMember.userId, householdId: schema.householdMember.householdId })
    .from(schema.householdMember)
    .where(
      inArray(
        schema.householdMember.userId,
        [...new Set(sends.map((send) => send.userId))],
      ),
    );
  const memberships = new Set(members.map((member) => `${member.userId}/${member.householdId}`));
  return (send: { userId: string; householdId: string }) => memberships.has(`${send.userId}/${send.householdId}`);
}

/** How many emails one sweep looks up at a time. */
const EMAIL_BATCH = 100;

/**
 * Emails each Reminder whose email is pending, the soonest due first, and returns how many it sent (see
 * `emailReminder` for those it skips). A send that fails stays pending, so a later sweep retries it until it's sent or
 * late.
 *
 * Nothing is locked while Resend is called, so sweeps running at once may both send an email: its idempotency key,
 * from the delivery key and its person, makes that one email.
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
        userId: delivery.userId,
        deliveryKey: delivery.deliveryKey,
        sendAt: delivery.sendAt,
        ...sourceColumns,
        to: schema.user.email,
        title: schema.reminder.title,
        body: schema.reminder.body,
        preferences: getTableColumns(schema.userPreferences),
      })
      .from(delivery)
      .innerJoin(
        schema.reminder,
        and(eq(schema.reminder.deliveryKey, delivery.deliveryKey), eq(schema.reminder.userId, delivery.userId)),
      )
      // Someone no longer in the Household gets none of its emails.
      .innerJoin(
        schema.householdMember,
        and(eq(schema.householdMember.userId, delivery.userId), eq(schema.householdMember.householdId, delivery.householdId)),
      )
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
  send: { userId: string; deliveryKey: string; sendAt: Date; to: string; title: string; body: string; preferences: ReminderPreferences },
  reminded: Reminded | undefined,
  now: Date,
): Promise<ReminderEmailStatus> {
  if (isTooLateToEmail(send.sendAt, now)) return "late";
  if (!reminded || reminded.record.text(send.deliveryKey, send.userId) === undefined) return "withdrawn";
  if (!reminded.source.emailsOn(send.preferences)) return "off";
  try {
    const email = reminderEmail({ ...send, link: reminded.record.link, kind: reminded.source.kind }, mailer.appUrl);
    const result = await mailer.sendEmail(email, { idempotencyKey: reminderEmailIdempotencyKey(send.deliveryKey, send.userId) });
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
  deliveryKey: schema.reminder.deliveryKey,
};

type ReminderRow = {
  id: string;
  title: string;
  body: string;
  createdAt: Date;
  readAt: Date | null;
  deliveryKey: string;
} & SourcedSend;

const noDueStatus: ReminderDueStatus = () => null;

/**
 * The user's Reminders matching `where`, the latest sent first, each with the record it's about (none when its
 * record, and so its delivery, has been deleted).
 */
function reminderRows(db: Database, userId: string, where?: SQL, limit?: number): Promise<ReminderRow[]> {
  const query = db
    .select({ ...reminderColumns, ...sourceColumns })
    .from(schema.reminder)
    .leftJoin(delivery, and(eq(delivery.deliveryKey, schema.reminder.deliveryKey), eq(delivery.userId, schema.reminder.userId)))
    .where(and(mine(userId), where))
    .orderBy(desc(schema.reminder.seq));
  return limit === undefined ? query : query.limit(limit);
}

/** The Reminders of `rows`, each with whether its record is Due Soon or Overdue now (see `ReminderSource`). */
async function toReminders(db: Database, userId: string, rows: ReminderRow[]): Promise<Reminder[]> {
  const statuses = await Promise.all(
    REMINDER_SOURCES.map(async (source) => {
      const ids = [...new Set(rows.flatMap((row) => row[source.column] ?? []))];
      const statusOf = ids.length === 0 || !source.dueStatuses ? noDueStatus : await source.dueStatuses(db, userId, ids);
      return { column: source.column, statusOf };
    }),
  );
  return rows.map(({ createdAt, readAt, deliveryKey, ...row }) => {
    const status = statuses.find(({ column }) => row[column] !== null);
    return {
      id: row.id,
      title: row.title,
      body: row.body,
      sentAt: createdAt.toISOString(),
      read: readAt !== null,
      dueStatus: status ? status.statusOf(row[status.column]!, deliveryKey) : null,
    };
  });
}

/** The user's own Reminders from the Household they're in now: leaving a Household leaves its Reminders behind. */
function mine(userId: string) {
  return and(
    eq(schema.reminder.userId, userId),
    sql`${schema.reminder.householdId} = (select ${schema.householdMember.householdId} from ${schema.householdMember} where ${schema.householdMember.userId} = ${userId})`,
  );
}

function ownReminder(userId: string, id: string) {
  return and(eq(schema.reminder.id, id), mine(userId));
}

/** The user's Reminders, the latest sent first. */
export async function listReminders(db: Database, userId: string): Promise<Reminder[]> {
  return toReminders(db, userId, await reminderRows(db, userId));
}

/** The latest `limit` of the user's Reminders they haven't read, the latest sent first. */
export async function listUnreadReminders(db: Database, userId: string, limit: number): Promise<Reminder[]> {
  return toReminders(db, userId, await reminderRows(db, userId, isNull(schema.reminder.readAt), limit));
}

/** How many of the user's Reminders they haven't read. */
export async function unreadReminderCount(db: Database, userId: string): Promise<number> {
  const [row] = await db
    .select({ count: count() })
    .from(schema.reminder)
    .where(and(mine(userId), isNull(schema.reminder.readAt)));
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
  await db.update(schema.reminder).set({ readAt }).where(ownReminder(userId, id));
  const [reminder] = await toReminders(db, userId, await reminderRows(db, userId, eq(schema.reminder.id, id)));
  return reminder;
}

/** Marks every one of the user's unread Reminders read. */
export async function markAllRemindersRead(db: Database, userId: string) {
  await db
    .update(schema.reminder)
    .set({ readAt: new Date() })
    .where(and(mine(userId), isNull(schema.reminder.readAt)));
}

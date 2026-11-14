import { schema } from "@adulting/database";
import type { ReminderSend } from "@adulting/shared";
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { effectivePreferences, type EffectivePreferencesToday } from "./effective-preferences";
import type { ReminderSource } from "./reminder-source";
import type { Writer } from "./writer";

const delivery = schema.reminderDelivery;

/** One person a Household's Reminders go to, on their own settings. */
export type ReminderRecipient = {
  userId: string;
  /**
   * When they joined the Household, by invite or by its being copied for them, as they get only what's due after it;
   * null for whoever started it, who gets every send. Handing over the Owner role leaves it as it was, so a Partner
   * made Owner doesn't catch up on what was due before they joined, and the old Owner keeps what was already theirs.
   */
  joinedAt: Date | null;
  preferences: EffectivePreferencesToday;
};

/** Everyone in the Household, each with the settings their Reminders go by. */
export async function reminderRecipients(db: Writer, householdId: string): Promise<ReminderRecipient[]> {
  const members = await db
    .select({ userId: schema.householdMember.userId, joinedAt: schema.householdMember.joinedAt })
    .from(schema.householdMember)
    .where(eq(schema.householdMember.householdId, householdId));
  return Promise.all(
    members.map(async (member) => ({
      userId: member.userId,
      joinedAt: member.joinedAt,
      preferences: await effectivePreferences(db, member.userId),
    })),
  );
}

/** Identifies a send to one person: at most one per record, occasion and person. */
export function recipientKey(userId: string, deliveryKey: string) {
  return `${userId}/${deliveryKey}`;
}

/** A send of one of the plan's records already in the schedule, sent or not. */
export type ScheduledSend = { id: string; userId: string; deliveryKey: string; sendAt: Date; sentAt: Date | null };

/** What a source's sends for one person are worked out at. */
export type SendContext = {
  now: Date;
  /**
   * When this person's sends of the record must be due after (when they joined), judged by the send's own time
   * before it's caught up to `now`; undefined if they get every send.
   */
  dueAfter: Date | undefined;
  /** The delivery keys of the plan's records already sent to this person. */
  sent: ReadonlySet<string>;
};

/** How to work out again the sends of some records of one Reminder Source, for everyone in their Household. */
export type SendPlan<R extends { id: string; createdAt: Date }> = {
  /** The send's column naming the record it's for. */
  column: ReminderSource["column"];
  records: R[];
  /** The sends `record` makes for `person` now. */
  sendsFor: (record: R, person: ReminderRecipient, context: SendContext) => ReminderSend[];
  /** Whether a send already due is scheduled, for the next sweep to catch up on, or left out as its time has passed. */
  catchesUp: boolean;
  /**
   * Whether a pending send the record no longer makes is kept once it's already due, for the next sweep to catch up
   * on, rather than dropped.
   */
  keepsDue: (row: ScheduledSend, record: R) => boolean;
  /** Whether a pending send already due moves to its new time, rather than staying due for the next sweep. */
  movesDue: boolean;
  /**
   * Whether a person is passed over for a send already due for someone when they joined, for what `dueAfter` can't
   * tell: a Maintenance Item's mileage only says it's due at the reading that made it so. A Due Date's sends are
   * judged by `dueAfter` alone, as one due before they joined at someone else's time may be due after at their own.
   */
  passesOverDueBeforeJoining: boolean;
};

/**
 * When sends of a record must be due after for this person: when they joined, unless the record was added since, as
 * a Reminder it catches up on then became due only when it was added.
 */
function dueAfterFor({ joinedAt }: ReminderRecipient, record: { createdAt: Date }) {
  return joinedAt !== null && record.createdAt <= joinedAt ? joinedAt : undefined;
}

/** The keys of the sends already made or due for someone when this person joined. */
function dueBeforeTheyJoined({ joinedAt }: ReminderRecipient, rows: ScheduledSend[]) {
  return new Set(joinedAt === null ? [] : rows.filter((row) => row.sendAt <= joinedAt).map((row) => row.deliveryKey));
}

/**
 * Works out the sends of the plan's records again, for everyone in the Household, each by their own settings: one
 * per send each record makes for each person, none due before they joined. A pending send no longer made is dropped,
 * as is everyone's who has left, unless the plan keeps it once due; a sent one is never moved or dropped, so it isn't
 * sent twice. Deleting a record deletes its sends with it.
 */
export async function scheduleSends<R extends { id: string; createdAt: Date }>(
  db: Writer,
  householdId: string,
  plan: SendPlan<R>,
) {
  if (plan.records.length === 0) return;
  const recipients = await reminderRecipients(db, householdId);
  const members = new Set(recipients.map((recipient) => recipient.userId));
  const column = delivery[plan.column];
  const existing = await db
    .select({
      id: delivery.id,
      userId: delivery.userId,
      deliveryKey: delivery.deliveryKey,
      sendAt: delivery.sendAt,
      sentAt: delivery.sentAt,
      recordId: column,
    })
    .from(delivery)
    .where(
      inArray(
        column,
        plan.records.map((record) => record.id),
      ),
    );
  const now = new Date();

  const sends = recipients.flatMap((person) => {
    const sent = new Set(existing.flatMap((row) => (row.sentAt !== null && row.userId === person.userId ? [row.deliveryKey] : [])));
    const passedOver = plan.passesOverDueBeforeJoining ? dueBeforeTheyJoined(person, existing) : new Set<string>();
    return plan.records.flatMap((record) =>
      plan
        .sendsFor(record, person, { now, dueAfter: dueAfterFor(person, record), sent })
        .filter(({ deliveryKey }) => !passedOver.has(deliveryKey))
        .map(({ deliveryKey, sendAt }) => ({
          userId: person.userId,
          householdId,
          [plan.column]: record.id,
          deliveryKey,
          sendAt,
        })),
    );
  });

  const keys = new Set(sends.map((send) => recipientKey(send.userId, send.deliveryKey)));
  const records = new Map(plan.records.map((record) => [record.id, record]));
  const dropped = existing.filter((row) => {
    if (row.sentAt !== null || keys.has(recipientKey(row.userId, row.deliveryKey))) return false;
    if (!members.has(row.userId)) return true;
    const record = row.recordId === null ? undefined : records.get(row.recordId);
    return !(row.sendAt <= now && record !== undefined && plan.keepsDue(row, record));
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

  const toWrite = plan.catchesUp ? sends : sends.filter((send) => send.sendAt > now);
  if (toWrite.length > 0) {
    await db
      .insert(delivery)
      .values(toWrite)
      .onConflictDoUpdate({
        target: [delivery.deliveryKey, delivery.userId],
        set: { sendAt: sql`excluded.send_at` },
        setWhere: and(isNull(delivery.sentAt), plan.movesDue ? undefined : gt(delivery.sendAt, now)),
      });
  }
}

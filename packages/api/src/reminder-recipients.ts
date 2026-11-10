import { schema } from "@adulting/database";
import { eq } from "drizzle-orm";
import { effectivePreferences, type EffectivePreferencesToday } from "./effective-preferences";
import type { Writer } from "./writer";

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

/** Whether a send due at `sendAt` is for this person: it's due after they joined. */
export function receives({ joinedAt }: ReminderRecipient, sendAt: Date) {
  return joinedAt === null || sendAt > joinedAt;
}

/** Identifies a send to one person: at most one per record, occasion and person. */
export function recipientKey(userId: string, deliveryKey: string) {
  return `${userId}/${deliveryKey}`;
}

/**
 * When sends of a record must be due after for this person: when they joined, unless the record was added since, as
 * a Reminder it catches up on then became due only when it was added.
 */
export function dueAfterFor({ joinedAt }: ReminderRecipient, record: { createdAt: Date }) {
  return joinedAt !== null && record.createdAt <= joinedAt ? joinedAt : undefined;
}

/**
 * The keys of the sends already made or due for someone else when this person joined, for what `dueAfterFor` can't
 * tell: a Maintenance Item's mileage only says it's due at the reading that made it so.
 */
export function dueBeforeTheyJoined({ joinedAt }: ReminderRecipient, rows: { deliveryKey: string; sendAt: Date }[]) {
  return new Set(joinedAt === null ? [] : rows.filter((row) => row.sendAt <= joinedAt).map((row) => row.deliveryKey));
}

import { schema } from "@adulting/database";
import { eq } from "drizzle-orm";
import { effectivePreferences, type EffectivePreferencesToday } from "./effective-preferences";
import type { Writer } from "./writer";

/** One person a Household's Reminders go to, on their own settings. */
export type ReminderRecipient = {
  userId: string;
  /** When a Partner joined, as they get only what's due after it; null for the Owner, who gets every send. */
  joinedAt: Date | null;
  preferences: EffectivePreferencesToday;
};

/** Everyone in the Household, each with the settings their Reminders go by. */
export async function reminderRecipients(db: Writer, householdId: string): Promise<ReminderRecipient[]> {
  const members = await db
    .select({ userId: schema.householdMember.userId, role: schema.householdMember.role, createdAt: schema.householdMember.createdAt })
    .from(schema.householdMember)
    .where(eq(schema.householdMember.householdId, householdId));
  return Promise.all(
    members.map(async (member) => ({
      userId: member.userId,
      joinedAt: member.role === "owner" ? null : member.createdAt,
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
 * The keys of the sends already due for someone else when this person joined. A source that catches up on a missed
 * send times it `now`, so it'd otherwise look due after they joined: they're passed over for this person instead.
 */
export function dueBeforeTheyJoined({ joinedAt }: ReminderRecipient, rows: { deliveryKey: string; sendAt: Date }[]) {
  return new Set(joinedAt === null ? [] : rows.filter((row) => row.sendAt <= joinedAt).map((row) => row.deliveryKey));
}

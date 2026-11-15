import { schema } from "@adulting/database";
import { and, eq, inArray, isNotNull, type SQL } from "drizzle-orm";
import { recordAction } from "./action-log";
import type { Writer } from "./writer";

/** How long Support Access lasts once a user switches it on. */
export const SUPPORT_ACCESS_HOURS = 24;

/** A user's Support Access: when it ends while it's on, else null. */
export type SupportAccess = { endsAt: Date | null };

/** The stored end `endsAt` if Support Access is still on at `now`, else null: a time that has passed means it's off. */
export function endIfStillOn(endsAt: Date | null, now: Date): Date | null {
  return endsAt && endsAt.getTime() > now.getTime() ? endsAt : null;
}

/** Whether `userId` has Support Access on at `now`. */
export async function getSupportAccess(db: Writer, userId: string, now = new Date()): Promise<SupportAccess> {
  const [row] = await db
    .select({ endsAt: schema.user.supportAccessEndsAt })
    .from(schema.user)
    .where(eq(schema.user.id, userId));
  return { endsAt: endIfStillOn(row?.endsAt ?? null, now) };
}

/**
 * The latest a Support Access session as `session.userId` may last: until their Support Access ends, or, with it off,
 * no later than the session already ends.
 */
export async function supportAccessSessionEnd(db: Writer, session: { userId: string; expiresAt: Date }): Promise<Date> {
  return (await getSupportAccess(db, session.userId)).endsAt ?? new Date(session.expiresAt);
}

/**
 * Switches `userId`'s Support Access on for 24 hours from `now`. Switching it on again while it's on restarts the 24
 * hours, for a Support Access session in use too. Switched on after it was off, it's a new grant: a Support Access
 * session left over from an earlier one is ended, so it can't come back to life with it.
 */
export async function switchOnSupportAccess(db: Writer, userId: string, now = new Date()): Promise<SupportAccess> {
  const endsAt = new Date(now.getTime() + SUPPORT_ACCESS_HOURS * 60 * 60 * 1000);
  await db.transaction(async (tx) => {
    const [user] = await tx
      .select({ endsAt: schema.user.supportAccessEndsAt })
      .from(schema.user)
      .where(eq(schema.user.id, userId))
      .for("update");
    const theirs = eq(schema.session.userId, userId);
    if (endIfStillOn(user?.endsAt ?? null, now)) {
      await tx
        .update(schema.session)
        .set({ expiresAt: endsAt })
        .where(and(theirs, isNotNull(schema.session.impersonatedBy)));
    } else {
      await endSupportAccessSessions(tx, theirs);
    }
    await tx.update(schema.user).set({ supportAccessEndsAt: endsAt }).where(eq(schema.user.id, userId));
  });
  return { endsAt };
}

/** Switches `userId`'s Support Access off before it ends, ending any Support Access session an Administrator is using as them. */
export async function switchOffSupportAccess(db: Writer, userId: string): Promise<SupportAccess> {
  await db.transaction(async (tx) => {
    await tx.update(schema.user).set({ supportAccessEndsAt: null }).where(eq(schema.user.id, userId));
    await endSupportAccessSessions(tx, eq(schema.session.userId, userId));
  });
  return { endsAt: null };
}

/**
 * Ends the Support Access sessions among those `which` picks (a condition on `session`): deletes them, and records each
 * one's ending in the Action log under the Administrator who was using it. Every way a Support Access session ends
 * comes through here, Better Auth's own deletes included (`auth.ts`). Only the delete that removes a row records it, so
 * no session's ending is recorded twice.
 */
export async function endSupportAccessSessions(db: Writer, which: SQL) {
  const ended = await db
    .delete(schema.session)
    .where(and(which, isNotNull(schema.session.impersonatedBy)))
    .returning({ userId: schema.session.userId, administratorId: schema.session.impersonatedBy });
  if (ended.length === 0) return;
  const ids = [...new Set(ended.flatMap((session) => [session.userId, session.administratorId!]))];
  const people = await db.select({ id: schema.user.id, email: schema.user.email }).from(schema.user).where(inArray(schema.user.id, ids));
  const byId = new Map(people.map((person) => [person.id, person]));
  for (const session of ended) {
    const administrator = byId.get(session.administratorId!);
    const user = byId.get(session.userId);
    if (administrator && user) await recordAction(db, administrator, "ended_support_access", { label: user.email, id: user.id });
  }
}

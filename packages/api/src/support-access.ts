import { schema } from "@adulting/database";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { recordAction } from "./action-log";
import type { Writer } from "./writer";

/** How long Support Access lasts once a user switches it on. */
export const SUPPORT_ACCESS_HOURS = 24;

/** A user's Support Access: when it ends while it's on, else null. */
export type SupportAccess = { endsAt: Date | null };

/** `endsAt` as it stands at `now`: a time that has passed means it's off. */
export function supportAccessAt(endsAt: Date | null, now: Date): Date | null {
  return endsAt && endsAt.getTime() > now.getTime() ? endsAt : null;
}

/** Whether `userId` has Support Access on at `now`. */
export async function getSupportAccess(db: Writer, userId: string, now = new Date()): Promise<SupportAccess> {
  const [row] = await db
    .select({ endsAt: schema.user.supportAccessEndsAt })
    .from(schema.user)
    .where(eq(schema.user.id, userId));
  return { endsAt: supportAccessAt(row?.endsAt ?? null, now) };
}

/** Switches `userId`'s Support Access on for 24 hours from `now`. */
export async function switchOnSupportAccess(db: Writer, userId: string, now = new Date()): Promise<SupportAccess> {
  const endsAt = new Date(now.getTime() + SUPPORT_ACCESS_HOURS * 60 * 60 * 1000);
  await db.update(schema.user).set({ supportAccessEndsAt: endsAt }).where(eq(schema.user.id, userId));
  return { endsAt };
}

/**
 * Switches `userId`'s Support Access off before it ends, ending any Support Access session an Administrator is using as
 * them. Each one ended is recorded in the Action log, under that Administrator.
 */
export async function switchOffSupportAccess(db: Writer, userId: string): Promise<SupportAccess> {
  await db.transaction(async (tx) => {
    const [user] = await tx
      .update(schema.user)
      .set({ supportAccessEndsAt: null })
      .where(eq(schema.user.id, userId))
      .returning({ email: schema.user.email });
    const ended = await tx
      .delete(schema.session)
      .where(and(eq(schema.session.userId, userId), isNotNull(schema.session.impersonatedBy)))
      .returning({ administratorId: schema.session.impersonatedBy });
    const administratorIds = [...new Set(ended.map((session) => session.administratorId!))];
    if (!user || administratorIds.length === 0) return;
    const administrators = await tx
      .select({ id: schema.user.id, email: schema.user.email })
      .from(schema.user)
      .where(inArray(schema.user.id, administratorIds));
    for (const administrator of administrators) {
      await recordAction(tx, administrator, "ended_support_access", { label: user.email, id: userId });
    }
  });
  return { endsAt: null };
}

/**
 * Whether `viewing` is a Support Access session whose Support Access is no longer on: it has ended, whatever the
 * session row says. A user's own session never is.
 */
export async function isEndedSupportAccessSession(
  db: Writer,
  viewing: { user: { id: string }; session: { impersonatedBy?: string | null } },
  now = new Date(),
) {
  if (!viewing.session.impersonatedBy) return false;
  return (await getSupportAccess(db, viewing.user.id, now)).endsAt === null;
}

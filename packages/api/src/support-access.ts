import { schema } from "@adulting/database";
import { eq } from "drizzle-orm";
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

/** Switches `userId`'s Support Access off before it ends. */
export async function switchOffSupportAccess(db: Writer, userId: string): Promise<SupportAccess> {
  await db.update(schema.user).set({ supportAccessEndsAt: null }).where(eq(schema.user.id, userId));
  return { endsAt: null };
}

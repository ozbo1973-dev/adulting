import { schema, type Database } from "@adulting/database";
import { counted } from "@adulting/shared";
import type { FeedbackCreate } from "@adulting/validation";
import { and, asc, eq, gte } from "drizzle-orm";
import type { Caller } from "./households";

/** A user can send this many in any rolling `FEEDBACK_WINDOW_MS`. */
const FEEDBACK_LIMIT = 5;
const FEEDBACK_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Refused: `retryAt` is the first instant a send is taken, and the wait and message are from the same clock reading. */
export type FeedbackSent = { sent: true } | { sent: false; retryAt: Date; retryAfterSeconds: number; message: string };

/**
 * Stored with the Household the sender is in now, which stays its Household if they later leave. Refused, with when
 * to try again, once the sender has sent `FEEDBACK_LIMIT` in the last 24 hours: counted from the Feedback itself, the
 * sender's row locked so two sends at once can't both slip under the limit.
 */
export async function sendFeedback(
  db: Database,
  caller: Caller,
  input: FeedbackCreate,
  userAgent: string | undefined,
): Promise<FeedbackSent> {
  // From the app's clock, not the database's, so the window and the stored times agree.
  const now = new Date();
  return db.transaction(async (tx) => {
    await tx.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.id, caller.userId)).for("update");
    const recent = await tx
      .select({ createdAt: schema.feedback.createdAt })
      .from(schema.feedback)
      .where(
        and(
          eq(schema.feedback.senderId, caller.userId),
          gte(schema.feedback.createdAt, new Date(now.getTime() - FEEDBACK_WINDOW_MS)),
        ),
      )
      .orderBy(asc(schema.feedback.seq));
    if (recent.length >= FEEDBACK_LIMIT) {
      // Under the limit again once enough of them are more than 24 hours old.
      const oldestThatCounts = recent[recent.length - FEEDBACK_LIMIT]!.createdAt;
      return refused(new Date(oldestThatCounts.getTime() + FEEDBACK_WINDOW_MS), now);
    }
    await tx.insert(schema.feedback).values({
      senderId: caller.userId,
      householdId: caller.householdId,
      kind: input.kind,
      message: input.message,
      page: input.page,
      userAgent: userAgent || null,
      createdAt: now,
    });
    return { sent: true };
  });
}

/**
 * The window counts a send made exactly 24 hours ago, so the first one taken is a millisecond after `windowEnds`.
 * `Retry-After` rounds that up to whole seconds. The message ("You can send more in 19 hours.") rounds the wait to
 * `windowEnds` up to whole minutes or hours, so it's never sooner than it says.
 */
function refused(windowEnds: Date, now: Date): FeedbackSent {
  const retryAt = new Date(windowEnds.getTime() + 1);
  const minutes = Math.max(1, Math.ceil((windowEnds.getTime() - now.getTime()) / 60_000));
  const wait = minutes < 60 ? counted(minutes, "minute") : counted(Math.ceil(minutes / 60), "hour");
  return {
    sent: false,
    retryAt,
    retryAfterSeconds: Math.max(0, Math.ceil((retryAt.getTime() - now.getTime()) / 1000)),
    message: `You've sent a lot of feedback recently. You can send more in ${wait}.`,
  };
}

import { schema, type Database } from "@adulting/database";
import type { FeedbackCreate } from "@adulting/validation";
import { and, asc, eq, gte } from "drizzle-orm";
import type { Caller } from "./households";

/** A user can send this many in any rolling `FEEDBACK_WINDOW_MS`. */
export const FEEDBACK_LIMIT = 5;
const FEEDBACK_WINDOW_MS = 24 * 60 * 60 * 1000;

export type FeedbackSent = { sent: true } | { sent: false; retryAt: Date };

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
      return { sent: false, retryAt: new Date(oldestThatCounts.getTime() + FEEDBACK_WINDOW_MS) };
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

/** "You can send more in 19 hours.": rounded up, so it's never sooner than it says. */
export function tooMuchFeedbackMessage(waitMs: number) {
  const minutes = Math.max(1, Math.ceil(waitMs / 60_000));
  const wait = minutes < 60 ? plural(minutes, "minute") : plural(Math.ceil(minutes / 60), "hour");
  return `You've sent a lot of feedback recently. You can send more in ${wait}.`;
}

function plural(count: number, unit: string) {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

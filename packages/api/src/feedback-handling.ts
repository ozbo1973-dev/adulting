import { schema, type Database } from "@adulting/database";
import type { FeedbackStatus } from "@adulting/shared";
import type { FeedbackUpdate } from "@adulting/validation";
import { eq } from "drizzle-orm";

// An Administrator keeping track of the Feedback they've dealt with. Unlike what's done to users, none of it is
// recorded in the Action log.

export type FeedbackHandlingFailure = { error: "not_found" };

/** Its status, in any direction, and its GitHub issue link; each is left alone when the update leaves it out. */
export async function updateFeedback(
  db: Database,
  id: string,
  { status, issueUrl }: FeedbackUpdate,
): Promise<{ id: string; status: FeedbackStatus; issueUrl: string | null } | FeedbackHandlingFailure> {
  const { feedback } = schema;
  const [updated] = await db
    .update(feedback)
    .set({ status, issueUrl })
    .where(eq(feedback.id, id))
    .returning({ id: feedback.id, status: feedback.status, issueUrl: feedback.issueUrl });
  return updated ?? { error: "not_found" };
}

/** For good: junk needn't be kept. */
export async function deleteFeedback(db: Database, id: string): Promise<{ deleted: true } | FeedbackHandlingFailure> {
  const deleted = await db
    .delete(schema.feedback)
    .where(eq(schema.feedback.id, id))
    .returning({ id: schema.feedback.id });
  return deleted.length > 0 ? { deleted: true } : { error: "not_found" };
}

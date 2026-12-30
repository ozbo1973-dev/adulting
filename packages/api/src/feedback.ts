import { schema, type Database } from "@adulting/database";
import type { FeedbackCreate } from "@adulting/validation";
import type { Caller } from "./households";

/** Stored with the Household the sender is in now, which stays its Household if they later leave. */
export async function sendFeedback(db: Database, caller: Caller, input: FeedbackCreate, userAgent: string | undefined) {
  await db.insert(schema.feedback).values({
    senderId: caller.userId,
    householdId: caller.householdId,
    kind: input.kind,
    message: input.message,
    page: input.page,
    userAgent: userAgent || null,
  });
}

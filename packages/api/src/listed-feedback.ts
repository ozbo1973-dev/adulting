import { schema, type Database } from "@adulting/database";
import type { FeedbackKind, FeedbackStatus } from "@adulting/shared";
import type { FeedbackListFilter } from "@adulting/validation";
import { and, count, desc, eq } from "drizzle-orm";
import { householdOwnerOf, namedHousehold } from "./household-administration";

/** Feedback as the admin Feedback page shows it. */
export type ListedFeedback = {
  id: string;
  kind: FeedbackKind;
  message: string;
  status: FeedbackStatus;
  issueUrl: string | null;
  page: string;
  userAgent: string | null;
  sentAt: Date;
  /** Null once the sender is deleted. */
  sender: { id: string; name: string; email: string } | null;
  /** The Household it was sent from, named as the admin area names it (`householdName`); null once it's deleted. */
  household: { id: string; name: string } | null;
};

/** Every piece of Feedback, or those with `status` and `kind`, newest first. */
export async function listFeedback(db: Database, { status, kind }: FeedbackListFilter = {}): Promise<ListedFeedback[]> {
  const { feedback, user } = schema;
  const owner = householdOwnerOf(db, feedback.householdId);
  const rows = await db
    .select({
      id: feedback.id,
      kind: feedback.kind,
      message: feedback.message,
      status: feedback.status,
      issueUrl: feedback.issueUrl,
      page: feedback.page,
      userAgent: feedback.userAgent,
      sentAt: feedback.createdAt,
      senderId: feedback.senderId,
      senderName: user.name,
      senderEmail: user.email,
      householdId: feedback.householdId,
      ownerName: owner.ownerName,
    })
    .from(feedback)
    .leftJoin(user, eq(user.id, feedback.senderId))
    .leftJoin(...owner.join)
    .where(and(status ? eq(feedback.status, status) : undefined, kind ? eq(feedback.kind, kind) : undefined))
    .orderBy(desc(feedback.seq));
  return rows.map(({ senderId, senderName, senderEmail, householdId, ownerName, ...row }) => ({
    ...row,
    sender:
      senderId && senderName !== null && senderEmail !== null
        ? { id: senderId, name: senderName, email: senderEmail }
        : null,
    household: namedHousehold(householdId, ownerName),
  }));
}

/** For the badge on the admin nav. */
export async function newFeedbackCount(db: Database): Promise<number> {
  const [row] = await db.select({ count: count() }).from(schema.feedback).where(eq(schema.feedback.status, "new"));
  return row?.count ?? 0;
}

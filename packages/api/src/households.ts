import { schema } from "@adulting/database";
import { and, eq } from "drizzle-orm";
import type { Writer } from "./writer";

/** The Household a user is in, and their role in it. */
export type CallersHousehold = { id: string; role: schema.HouseholdRole };

/**
 * Who a request acts as: the signed-in user, and the Household whose records they act on. Records belong to the
 * Household; time zones, Connected Accounts and calendars are the user's own.
 */
export type Actor = { userId: string; householdId: string };

/** The Household the user is in, or undefined before they've been given one. */
export async function householdOf(db: Writer, userId: string): Promise<CallersHousehold | undefined> {
  const [member] = await db
    .select({ id: schema.householdMember.householdId, role: schema.householdMember.role })
    .from(schema.householdMember)
    .where(eq(schema.householdMember.userId, userId));
  return member;
}

/** The id of the Household's Owner, who is sent its Reminders until Partners are (#131). */
export async function householdOwner(db: Writer, householdId: string): Promise<string> {
  const [owner] = await db
    .select({ userId: schema.householdMember.userId })
    .from(schema.householdMember)
    .where(and(eq(schema.householdMember.householdId, householdId), eq(schema.householdMember.role, "owner")));
  if (!owner) throw new Error(`Household ${householdId} has no Owner`);
  return owner.userId;
}

/**
 * The Household the user is in, first creating one with them as its Owner if they have none. Sign-up calls this
 * once Better Auth has committed the user; every request calls it too, so that a failure in between can't lock
 * the user out.
 */
export async function ensureHousehold(db: Writer, userId: string): Promise<CallersHousehold> {
  const existing = await householdOf(db, userId);
  if (existing) return existing;
  return db.transaction(async (tx) => {
    const [household] = await tx.insert(schema.household).values({}).returning({ id: schema.household.id });
    const [member] = await tx
      .insert(schema.householdMember)
      .values({ userId, householdId: household!.id, role: "owner" })
      .onConflictDoNothing()
      .returning({ id: schema.householdMember.householdId, role: schema.householdMember.role });
    if (member) return member;
    // A simultaneous request got there first: keep its Household and drop this one.
    await tx.delete(schema.household).where(eq(schema.household.id, household!.id));
    return (await householdOf(tx, userId))!;
  });
}

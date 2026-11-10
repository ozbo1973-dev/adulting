import { schema } from "@adulting/database";
import { and, eq } from "drizzle-orm";
import type { Writer } from "./writer";

/** The Household a user is in, and their role in it. */
export type CallersHousehold = { id: string; role: schema.HouseholdRole };

/** Who's asking, where it takes both: their Household's records, seen on their own calendar. */
export type Caller = { userId: string; householdId: string };

/** Takes the person out of a Household's Reminders: those they've had of it, and its sends still to come. */
export async function withdrawRemindersOf(tx: Writer, userId: string, householdId: string) {
  await tx.delete(schema.reminder).where(and(eq(schema.reminder.userId, userId), eq(schema.reminder.householdId, householdId)));
  await tx
    .delete(schema.reminderDelivery)
    .where(and(eq(schema.reminderDelivery.userId, userId), eq(schema.reminderDelivery.householdId, householdId)));
}

/** Locks the Household's row in `tx`, so that who's in it and as what can't change until it commits. */
export async function lockHousehold(tx: Writer, householdId: string) {
  await tx.select({ id: schema.household.id }).from(schema.household).where(eq(schema.household.id, householdId)).for("update");
}

/** The Household the user is in, or undefined before they've been given one. */
export async function householdOf(db: Writer, userId: string): Promise<CallersHousehold | undefined> {
  const [member] = await db
    .select({ id: schema.householdMember.householdId, role: schema.householdMember.role })
    .from(schema.householdMember)
    .where(eq(schema.householdMember.userId, userId));
  return member;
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
      // Stamped here, not by the database, as it's the clock Reminders' send times are worked out on.
      .values({ userId, householdId: household!.id, role: "owner", createdAt: new Date() })
      .onConflictDoNothing()
      .returning({ id: schema.householdMember.householdId, role: schema.householdMember.role });
    if (member) return member;
    // A simultaneous request got there first: keep its Household and drop this one.
    await tx.delete(schema.household).where(eq(schema.household.id, household!.id));
    return (await householdOf(tx, userId))!;
  });
}

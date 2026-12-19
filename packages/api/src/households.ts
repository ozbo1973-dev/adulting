import { schema } from "@adulting/database";
import { count, eq } from "drizzle-orm";
import type { Writer } from "./writer";

/** The Household a user is in, and their role in it. */
export type CallersHousehold = { id: string; role: schema.HouseholdRole };

/**
 * Who's asking, as found once at the start of the request: the user, the Household they're in and their role in it,
 * and their name, for what's sent to someone else in it. An Owner-only act checks the role again under the
 * Household's lock (`lockAsOwner`), as it may have changed since.
 */
export type Caller = { userId: string; householdId: string; role: schema.HouseholdRole; name: string };

/**
 * Now, for when someone came into a Household or it was started. Stamped by the app, not by the database, as it's the
 * clock Reminders' send times are worked out on.
 */
export const joiningTime = () => new Date();

/**
 * Locks the Household's row in `tx`, so that who's in it and as what can't change until it commits, nor can its
 * Baselines or which Budget Months it has started.
 */
export async function lockHousehold(tx: Writer, householdId: string) {
  await tx.select({ id: schema.household.id }).from(schema.household).where(eq(schema.household.id, householdId)).for("update");
}

/** Who's asking, for `user`: their Household, given one first if they have none, and their role in it. */
export async function callerFor(db: Writer, user: { id: string; name: string }): Promise<Caller> {
  const { id: householdId, role } = await ensureHousehold(db, user.id);
  return { userId: user.id, householdId, role, name: user.name };
}

/**
 * Locks the caller's Household in `tx` and checks again that they're still in it as its Owner, as they may have
 * handed over or left since the request began. Inviting, resending and cancelling an invite, removing a Partner and
 * handing over each call this first in their transaction.
 */
export async function lockAsOwner(tx: Writer, caller: Caller): Promise<boolean> {
  await lockHousehold(tx, caller.householdId);
  const membership = await householdOf(tx, caller.userId);
  return membership?.id === caller.householdId && membership.role === "owner";
}

/** Why an Owner's act on one of their Partners was refused: they're no longer the Owner, or that's no Partner of theirs. */
export type PartnerActFailure = { error: "owner_only" } | { error: "not_found" };

/** `lockAsOwner`, then checks too that `partnerId` is still a Partner of the Household. Answers the Partner's Household, or why not. */
export async function lockForOwnerAndPartner(tx: Writer, owner: Caller, partnerId: string): Promise<CallersHousehold | PartnerActFailure> {
  if (!(await lockAsOwner(tx, owner))) return { error: "owner_only" };
  const partner = await householdOf(tx, partnerId);
  if (partner?.id !== owner.householdId || partner.role !== "partner") return { error: "not_found" };
  return partner;
}

/**
 * Locks the Household in `tx` and checks that `partnerId` is still one of its Partners, for an Administrator's act on
 * them: there's no Owner to check, as the act is for an Owner who is gone.
 */
export async function lockForPartner(tx: Writer, householdId: string, partnerId: string): Promise<boolean> {
  await lockHousehold(tx, householdId);
  const partner = await householdOf(tx, partnerId);
  return partner?.id === householdId && partner.role === "partner";
}

/** How many people are in the Household. */
export async function peopleIn(db: Writer, householdId: string) {
  const [row] = await db.select({ people: count() }).from(schema.householdMember).where(eq(schema.householdMember.householdId, householdId));
  return row!.people;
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
      .values({ userId, householdId: household!.id, role: "owner", createdAt: joiningTime() })
      .onConflictDoNothing()
      .returning({ id: schema.householdMember.householdId, role: schema.householdMember.role });
    if (member) return member;
    // A simultaneous request got there first: keep its Household and drop this one.
    await tx.delete(schema.household).where(eq(schema.household.id, household!.id));
    return (await householdOf(tx, userId))!;
  });
}

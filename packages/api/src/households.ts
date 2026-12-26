import { schema } from "@adulting/database";
import { count, eq } from "drizzle-orm";
import type { Writer } from "./writer";

export type CallersHousehold = { id: string; role: schema.HouseholdRole };

/**
 * Found once at the start of the request. An Owner-only act checks the role again under the Household's lock
 * (`lockAsOwner`), as it may have changed since. `name` is for what's sent to someone else in the Household.
 */
export type Caller = { userId: string; householdId: string; role: schema.HouseholdRole; name: string };

/** Stamped by the app, not by the database, as it's the clock Reminders' send times are worked out on. */
export const joiningTime = () => new Date();

/**
 * Locks the Household's row in `tx`, so that who's in it and as what can't change until it commits, nor can its
 * Baselines or which Budget Months it has started.
 */
export async function lockHousehold(tx: Writer, householdId: string) {
  await tx
    .select({ id: schema.household.id })
    .from(schema.household)
    .where(eq(schema.household.id, householdId))
    .for("update");
}

export async function callerFor(db: Writer, user: { id: string; name: string }): Promise<Caller> {
  const { id: householdId, role } = await ensureHousehold(db, user.id);
  return { userId: user.id, householdId, role, name: user.name };
}

/** Checks again under the lock, as the caller may have handed over or left since the request began. */
export async function lockAsOwner(tx: Writer, caller: Caller): Promise<boolean> {
  await lockHousehold(tx, caller.householdId);
  const membership = await householdOf(tx, caller.userId);
  return membership?.id === caller.householdId && membership.role === "owner";
}

/** Why an Owner's act on one of their Partners was refused: they're no longer the Owner, or that's no Partner of theirs. */
export type PartnerActFailure = { error: "owner_only" } | { error: "not_found" };

export async function lockForOwnerAndPartner(
  tx: Writer,
  owner: Caller,
  partnerId: string,
): Promise<CallersHousehold | PartnerActFailure> {
  if (!(await lockAsOwner(tx, owner))) return { error: "owner_only" };
  const partner = await householdOf(tx, partnerId);
  if (partner?.id !== owner.householdId || partner.role !== "partner") return { error: "not_found" };
  return partner;
}

/** For an Administrator's act on a Partner: there's no Owner to check, as the act is for an Owner who is gone. */
export async function lockForPartner(tx: Writer, householdId: string, partnerId: string): Promise<boolean> {
  await lockHousehold(tx, householdId);
  const partner = await householdOf(tx, partnerId);
  return partner?.id === householdId && partner.role === "partner";
}

export async function peopleIn(db: Writer, householdId: string) {
  const [row] = await db
    .select({ people: count() })
    .from(schema.householdMember)
    .where(eq(schema.householdMember.householdId, householdId));
  return row!.people;
}

export async function householdOf(db: Writer, userId: string): Promise<CallersHousehold | undefined> {
  const [member] = await db
    .select({ id: schema.householdMember.householdId, role: schema.householdMember.role })
    .from(schema.householdMember)
    .where(eq(schema.householdMember.userId, userId));
  return member;
}

/**
 * Sign-up calls this once Better Auth has committed the user; every request calls it too, so that a failure in
 * between can't lock the user out.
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

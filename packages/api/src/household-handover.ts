import { schema, type Database } from "@adulting/database";
import { eq } from "drizzle-orm";
import { householdOf, lockHousehold, type Caller } from "./households";

export type HandOverFailure = { error: "not_found" };

/**
 * The Owner makes a Partner of their Household its Owner, becoming a Partner themselves, in one step. The Household
 * is locked and both roles checked again first, so of two handovers made at once only the first is made: the second
 * finds its caller no longer the Owner. Nothing else changes: invites, records and everyone's Reminders stay as they are.
 */
export async function handOver(db: Database, owner: Caller, partnerId: string): Promise<{ handedOver: true } | HandOverFailure> {
  return db.transaction(async (tx) => {
    await lockHousehold(tx, owner.householdId);
    const ownersNow = await householdOf(tx, owner.userId);
    if (ownersNow?.id !== owner.householdId || ownersNow.role !== "owner") return { error: "not_found" } as const;
    const partner = await householdOf(tx, partnerId);
    if (partner?.id !== owner.householdId || partner.role !== "partner") return { error: "not_found" } as const;
    // In this order, as the Household may have only one Owner at any moment (`household_member_one_owner_idx`).
    await tx.update(schema.householdMember).set({ role: "partner" }).where(eq(schema.householdMember.userId, owner.userId));
    await tx.update(schema.householdMember).set({ role: "owner" }).where(eq(schema.householdMember.userId, partnerId));
    return { handedOver: true } as const;
  });
}

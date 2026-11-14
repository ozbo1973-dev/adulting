import { schema, type Database } from "@adulting/database";
import { and, eq } from "drizzle-orm";
import { isPending, type InviteMail } from "./household-invites";
import { moveMember } from "./household-move";
import { householdOf, lockForOwnerAndPartner, lockHousehold, peopleIn, type Caller, type PartnerActFailure } from "./households";

const invite = schema.householdInvite;

export type LeaveFailure = { error: "not_found" } | { error: "has_partners" };

/** The user leaves the Household they're in, keeping a copy of its records. The Owner can only once no Partners remain. */
export async function leaveHousehold(db: Database, { userId, householdId: id }: Caller): Promise<{ left: true; householdId: string } | LeaveFailure> {
  return db.transaction(async (tx) => {
    await lockHousehold(tx, id);
    const current = await householdOf(tx, userId);
    // Already gone since the request began, as a second click of Leave would find.
    if (!current || current.id !== id) return { error: "not_found" } as const;
    if (current.role === "owner") {
      if ((await peopleIn(tx, id)) > 1) return { error: "has_partners" } as const;
      // Nobody is left to run this Household, so its invites can't let anyone in.
      await tx
        .update(invite)
        .set({ cancelledAt: new Date() })
        .where(and(eq(invite.householdId, id), isPending()));
    }
    return { left: true, householdId: await moveMember(tx, userId, current, "own copy") } as const;
  });
}

export type RemoveFailure = PartnerActFailure;

/** Tells `email` they've been removed and that they now have their own Household. */
async function sendRemovedEmail(mail: InviteMail, email: string, ownerName: string) {
  const text = `${ownerName} removed you from their Household on Adulting.\n\nYou now have your own Household, with a copy of the records as they stood when you were removed. Sign in to carry on:\n\n${mail.appUrl}\n`;
  try {
    await mail.sendEmail({ to: email, subject: `${ownerName} removed you from their Adulting Household`, text });
  } catch (error) {
    // They're removed either way; the next time they sign in, their own Household is what they see.
    console.error("Couldn't email a removed Partner", error);
  }
}

/** The Owner removes a Partner from their Household, the Partner keeping a copy of its records, and tells them by email. */
export async function removePartner(
  db: Database,
  owner: Caller,
  partnerId: string,
  mail: InviteMail,
): Promise<{ removed: true } | RemoveFailure> {
  const result = await db.transaction(async (tx): Promise<{ email: string } | RemoveFailure> => {
    const partner = await lockForOwnerAndPartner(tx, owner, partnerId);
    if ("error" in partner) return partner;
    await moveMember(tx, partnerId, partner, "own copy");
    const [row] = await tx.select({ email: schema.user.email }).from(schema.user).where(eq(schema.user.id, partnerId));
    return { email: row!.email };
  });
  if ("error" in result) return result;
  await sendRemovedEmail(mail, result.email, owner.name);
  return { removed: true };
}

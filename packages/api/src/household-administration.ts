import { schema, type Database } from "@adulting/database";
import type { AdministratorMakeOwner } from "@adulting/validation";
import { and, asc, desc, eq } from "drizzle-orm";
import { recordAction, type ActingAdministrator } from "./action-log";
import type { InviteMail } from "./household-invites";
import { lockForPartner } from "./households";
import { isId } from "./id-param";
import type { Writer } from "./writer";

/** A Household as the admin area's Household page shows it. */
export type ManagedHousehold = {
  id: string;
  /** A Household has no name of its own, so it's known by its Owner's; null if it has no Owner. */
  ownerName: string | null;
  /** What the admin area calls it (`householdName`), which Delete Household is confirmed by typing. */
  name: string;
  /** Its people, the Owner first, then by name; `joinedAt` is when they came into this Household. */
  people: { id: string; name: string; email: string; role: schema.HouseholdRole; joinedAt: Date }[];
};

/** The Household `householdId` and its people, or undefined if there's none. Our own query, not the `admin` plugin's (ADR 0007). */
export async function getManagedHousehold(db: Database, householdId: string): Promise<ManagedHousehold | undefined> {
  if (!isId(householdId)) return undefined;
  const { household, householdMember, user } = schema;
  const [found] = await db.select({ id: household.id }).from(household).where(eq(household.id, householdId));
  if (!found) return undefined;
  const people = await db
    .select({ id: user.id, name: user.name, email: user.email, role: householdMember.role, joinedAt: householdMember.createdAt })
    .from(householdMember)
    .innerJoin(user, eq(user.id, householdMember.userId))
    .where(eq(householdMember.householdId, householdId))
    .orderBy(desc(eq(householdMember.role, "owner")), asc(user.name), asc(user.id));
  const owner = people.find((person) => person.role === "owner");
  const ownerName = owner?.name ?? null;
  return { id: found.id, ownerName, name: householdName(ownerName), people };
}

/** A Household has no name of its own, so the admin area calls it by its Owner's: "Avery's Household". */
export function householdName(ownerName: string | null) {
  return ownerName ? `${ownerName}'s Household` : "Household with no Owner";
}

/** Why Make Owner was refused: that's no Partner of the Household, or their email wasn't typed exactly to confirm it. */
export type MakeOwnerFailure = { error: "not_found" } | { error: "email_mismatch" };

/**
 * An Administrator makes a Partner of the Household its Owner, for an Owner who is gone; the previous Owner stays as a
 * Partner. It needs no consent, but is confirmed by typing the Partner's email. As with the Owner's own handover, the
 * Household is locked and the Partner's role checked again first, so two changes at once can't leave two Owners.
 * Nothing else changes: invites, records and everyone's Reminders stay as they are.
 */
export async function makeOwner(
  db: Database,
  by: ActingAdministrator,
  householdId: string,
  { userId, email }: AdministratorMakeOwner,
  mail: InviteMail,
): Promise<{ madeOwner: true } | MakeOwnerFailure> {
  const { user } = schema;
  const result = await db.transaction(async (tx): Promise<MadeOwner | MakeOwnerFailure> => {
    if (!(await lockForPartner(tx, householdId, userId))) return { error: "not_found" };
    const [partner] = await tx.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, userId));
    if (partner!.email !== email) return { error: "email_mismatch" };
    const previous = await handOwnershipTo(tx, householdId, userId);
    await recordAction(tx, by, "made_owner", { label: partner!.email, id: userId });
    return { owner: partner!, previousOwnerEmail: previous?.email };
  });
  if ("error" in result) return result;
  await sendMadeOwnerEmails(mail, result);
  return { madeOwner: true };
}

/**
 * Makes the Partner `userId` the Household's Owner in `tx`, and its Owner, if it has one, a Partner, answering who that
 * was. The caller has locked the Household and checked that `userId` is one of its Partners.
 */
export async function handOwnershipTo(tx: Writer, householdId: string, userId: string) {
  const { householdMember, user } = schema;
  const [previous] = await tx
    .select({ id: user.id, email: user.email })
    .from(householdMember)
    .innerJoin(user, eq(user.id, householdMember.userId))
    .where(and(eq(householdMember.householdId, householdId), eq(householdMember.role, "owner")));
  // In this order, as the Household may have only one Owner at any moment (`household_member_one_owner_idx`).
  if (previous) await tx.update(householdMember).set({ role: "partner" }).where(eq(householdMember.userId, previous.id));
  await tx.update(householdMember).set({ role: "owner" }).where(eq(householdMember.userId, userId));
  return previous;
}

/** Who to tell about a change of Owner: the new Owner, and the previous one if they're still around to be told. */
export type MadeOwner = { owner: { name: string; email: string }; previousOwnerEmail: string | undefined };

/** Tells the new Owner, and the previous one if there was one. A failure is logged, as the change is made either way. */
export async function sendMadeOwnerEmails(mail: InviteMail, { owner, previousOwnerEmail }: MadeOwner) {
  const emails = [
    {
      to: owner.email,
      subject: "You're now the Owner of your Adulting Household",
      text: `An Administrator made you the Owner of your Household on Adulting.

You can now invite and remove Partners and change the Household's settings. Sign in to carry on:

${mail.appUrl}
`,
    },
    ...(previousOwnerEmail
      ? [
          {
            to: previousOwnerEmail,
            subject: `${owner.name} is now the Owner of your Adulting Household`,
            text: `An Administrator made ${owner.name} the Owner of your Household on Adulting. You're still in it, as a Partner, and its records are as they were.

${mail.appUrl}
`,
          },
        ]
      : []),
  ];
  for (const email of emails) {
    try {
      await mail.sendEmail(email);
    } catch (error) {
      console.error("Couldn't email about Make Owner", error);
    }
  }
}

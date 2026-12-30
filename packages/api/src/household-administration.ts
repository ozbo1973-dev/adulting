import { schema, type Database } from "@adulting/database";
import type { AdministratorMakeOwner } from "@adulting/validation";
import { asc, desc, eq, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { recordAction, type ActingAdministrator } from "./action-log";
import { sendNotices, type AppMailer } from "./email";
import { lockForPartner } from "./households";
import { isId } from "./id-param";
import type { Writer } from "./writer";

/** `joinedAt` is when they came into this Household. */
export type ManagedPerson = { id: string; name: string; email: string; role: schema.HouseholdRole; joinedAt: Date };

export type ManagedHousehold = {
  id: string;
  /** A Household has no name of its own, so it's known by its Owner's; null if it has no Owner. */
  ownerName: string | null;
  /** `householdName`, which Delete Household is confirmed by typing. */
  name: string;
  /** The Owner first (`peopleOf`). */
  people: ManagedPerson[];
};

/** Our own query, not the `admin` plugin's (ADR 0007). */
export async function getManagedHousehold(db: Database, householdId: string): Promise<ManagedHousehold | undefined> {
  if (!isId(householdId)) return undefined;
  const [found] = await db
    .select({ id: schema.household.id })
    .from(schema.household)
    .where(eq(schema.household.id, householdId));
  if (!found) return undefined;
  const people = await peopleOf(db, householdId);
  const ownerName = people.find((person) => person.role === "owner")?.name ?? null;
  return { id: found.id, ownerName, name: householdName(ownerName), people };
}

/**
 * The Owner first, then by name and email. Each came into it when their membership says (`joined_at`), or, for whoever
 * started it, which it leaves null, when it was started.
 */
export async function peopleOf(db: Writer, householdId: string): Promise<ManagedPerson[]> {
  const { household, householdMember, user } = schema;
  return db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: householdMember.role,
      joinedAt: sql<Date>`coalesce(${householdMember.joinedAt}, ${household.createdAt})`.mapWith(
        householdMember.joinedAt,
      ),
    })
    .from(householdMember)
    .innerJoin(user, eq(user.id, householdMember.userId))
    .innerJoin(household, eq(household.id, householdMember.householdId))
    .where(eq(householdMember.householdId, householdId))
    .orderBy(desc(eq(householdMember.role, "owner")), asc(user.name), asc(user.email));
}

/** A Household has no name of its own, so the admin area calls it by its Owner's: "Avery's Household". */
export function householdName(ownerName: string | null) {
  return ownerName ? `${ownerName}'s Household` : "Household with no Owner";
}

/**
 * For a list that names the Household in its `householdId` column: left-join `join` and select `ownerName`, then give
 * both to `namedHousehold`.
 */
export function householdOwnerOf(db: Database, householdId: AnyPgColumn) {
  const { householdMember, user } = schema;
  const owners = db
    .select({ householdId: householdMember.householdId, ownerName: user.name })
    .from(householdMember)
    .innerJoin(user, eq(user.id, householdMember.userId))
    .where(eq(householdMember.role, "owner"))
    .as("household_owner");
  return { join: [owners, eq(owners.householdId, householdId)] as const, ownerName: owners.ownerName };
}

/** A listed Household and what the admin area calls it (`householdName`); null for none. */
export function namedHousehold(householdId: string | null, ownerName: string | null) {
  return householdId ? { id: householdId, name: householdName(ownerName) } : null;
}

export type MakeOwnerFailure = { error: "not_found" } | { error: "email_mismatch" };

/**
 * For an Owner who is gone; the previous Owner stays as a Partner. It needs no consent, but is confirmed by typing the
 * Partner's email. As with the Owner's own handover, the Household is locked and the Partner's role checked again first,
 * so two changes at once can't leave two Owners. Nothing else changes: invites, records and everyone's Reminders stay as
 * they are.
 */
export async function makeOwner(
  db: Database,
  by: ActingAdministrator,
  householdId: string,
  { userId, email }: AdministratorMakeOwner,
  mail: AppMailer,
): Promise<{ madeOwner: true } | MakeOwnerFailure> {
  const result = await db.transaction(async (tx): Promise<MadeOwner | MakeOwnerFailure> => {
    if (!(await lockForPartner(tx, householdId, userId))) return { error: "not_found" };
    const people = await peopleOf(tx, householdId);
    const partner = people.find((person) => person.id === userId)!;
    if (partner.email !== email) return { error: "email_mismatch" };
    const previous = await handOwnershipTo(tx, people, userId);
    await recordAction(tx, by, "made_owner", { label: partner.email, id: userId });
    return { owner: partner, previousOwnerEmail: previous?.email };
  });
  if ("error" in result) return result;
  await sendMadeOwnerEmails(mail, result);
  return { madeOwner: true };
}

/** `people` are the Household's (`peopleOf`), read after the caller locked it, and `userId` is one of its Partners. */
export async function handOwnershipTo(tx: Writer, people: ManagedPerson[], userId: string) {
  const { householdMember } = schema;
  const previous = people.find((person) => person.role === "owner");
  // In this order, as the Household may have only one Owner at any moment (`household_member_one_owner_idx`).
  if (previous)
    await tx.update(householdMember).set({ role: "partner" }).where(eq(householdMember.userId, previous.id));
  await tx.update(householdMember).set({ role: "owner" }).where(eq(householdMember.userId, userId));
  return previous;
}

/** Who to tell about a change of Owner: the new Owner, and the previous one if they're still around to be told. */
export type MadeOwner = { owner: { name: string; email: string }; previousOwnerEmail: string | undefined };

/** A failure is logged, as the change is made either way. */
export async function sendMadeOwnerEmails(mail: AppMailer, { owner, previousOwnerEmail }: MadeOwner) {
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
  await sendNotices(mail, emails, "about Make Owner");
}

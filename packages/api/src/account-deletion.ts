import { schema, type Database } from "@adulting/database";
import type { AdministratorDeleteHousehold, AdministratorDeleteUser } from "@adulting/validation";
import { and, asc, eq } from "drizzle-orm";
import { recordAction, type ActingAdministrator } from "./action-log";
import { handOwnershipTo, householdName, sendMadeOwnerEmails } from "./household-administration";
import type { InviteMail } from "./household-invites";
import { householdOf, lockHousehold } from "./households";
import type { Writer } from "./writer";

// Deleting users and Households is our own code, not the `admin` plugin's, as it touches Households (ADR 0007).
// The building blocks take a transaction, the caller having locked the Household (`lockHousehold`) and checked who's in it.

/**
 * Deletes the user in `tx`, and with them everything that's theirs alone, by the schema's cascades: their sessions (so
 * they're signed out at once), sign-in methods, place in a Household, preferences, calendars, Calendar Events and
 * Reminders. What they did in a Household stays among its records. Their Household itself is untouched, even if they
 * were its only person: delete it with `deleteHouseholdAndRecords`.
 */
export async function deleteUserAccount(tx: Writer, userId: string) {
  await tx.delete(schema.user).where(eq(schema.user.id, userId));
}

/**
 * Deletes the Household in `tx` with every record in it, by the schema's cascades: its finances, Vehicles,
 * Appointments, Due Dates, invites, Reminders and their sends, and its people's memberships. Its people's accounts
 * stay, without a Household: delete them with `deleteUserAccount` in the same transaction, as an account left
 * behind would be given a new, empty Household at its next request.
 */
export async function deleteHouseholdAndRecords(tx: Writer, householdId: string) {
  await tx.delete(schema.household).where(eq(schema.household.id, householdId));
}

/** Who to tell that an Administrator deleted their account, and whether their Household went with it. */
export type DeletedAccount = { email: string; householdDeleted: boolean };

/** Emails each person that an Administrator deleted their account. A failure is logged, as the delete is made either way. */
export async function sendDeletedAccountEmails(mail: InviteMail, accounts: DeletedAccount[]) {
  for (const { email, householdDeleted } of accounts) {
    const household = householdDeleted
      ? "Your Household and all its records were deleted with it."
      : "Your Household's records stay with the rest of its people.";
    try {
      await mail.sendEmail({
        to: email,
        subject: "Your Adulting account was deleted",
        text: `An Administrator deleted your Adulting account. You can no longer sign in with it.

${household}
`,
      });
    } catch (error) {
      console.error("Couldn't email about a deleted account", error);
    }
  }
}

/**
 * Why Delete user was refused: they're not in that Household, their email wasn't typed exactly to confirm it, or
 * they're its Owner and the Partner chosen to take over from them isn't one of its Partners.
 */
export type DeleteUserFailure = { error: "not_found" } | { error: "email_mismatch" } | { error: "new_owner_not_a_partner" };

type Deleted = { account: DeletedAccount; newOwner?: { name: string; email: string } };

/**
 * An Administrator deletes someone in the Household, confirmed by typing their email. A Partner is just removed, and
 * the Household and its records carry on. An Owner with Partners hands the Household to the Partner `newOwnerId`, or
 * by default the one who joined it first, and it carries on with them as Owner. An Owner with no Partners goes along
 * with their Household and its records. The Household is locked and its people checked again first, so someone
 * joining meanwhile isn't deleted with it, and the new Owner is still a Partner when made Owner.
 */
export async function deleteUser(
  db: Database,
  by: ActingAdministrator,
  householdId: string,
  { userId, email, newOwnerId }: AdministratorDeleteUser,
  mail: InviteMail,
): Promise<{ deleted: true } | DeleteUserFailure> {
  const result = await db.transaction(async (tx): Promise<Deleted | DeleteUserFailure> => {
    await lockHousehold(tx, householdId);
    const membership = await householdOf(tx, userId);
    if (membership?.id !== householdId) return { error: "not_found" };
    const [person] = await tx.select({ email: schema.user.email }).from(schema.user).where(eq(schema.user.id, userId));
    if (person!.email !== email) return { error: "email_mismatch" };
    const isOwner = membership.role === "owner";
    const newOwner = isOwner ? await successorIn(tx, householdId, newOwnerId) : undefined;
    if (newOwner === null) return { error: "new_owner_not_a_partner" };

    if (newOwner) await handOwnershipTo(tx, householdId, newOwner.id);
    else if (isOwner) await deleteHouseholdAndRecords(tx, householdId);
    await deleteUserAccount(tx, userId);
    const label = newOwner ? `${person!.email} (new Owner ${newOwner.email})` : person!.email;
    await recordAction(tx, by, "deleted_user", { label, id: userId });
    return { account: { email: person!.email, householdDeleted: isOwner && !newOwner }, newOwner };
  });
  if ("error" in result) return result;
  await sendDeletedAccountEmails(mail, [result.account]);
  if (result.newOwner) await sendMadeOwnerEmails(mail, { owner: result.newOwner, previousOwnerEmail: undefined });
  return { deleted: true };
}

/**
 * The Partner to make Owner of the locked Household in place of its Owner: `chosenId` if that's one of its Partners
 * (null if not), or with none chosen the Partner who joined it first, or undefined if it has no Partners.
 */
async function successorIn(tx: Writer, householdId: string, chosenId: string | undefined) {
  const { householdMember, user } = schema;
  const [partner] = await tx
    .select({ id: user.id, name: user.name, email: user.email })
    .from(householdMember)
    .innerJoin(user, eq(user.id, householdMember.userId))
    .where(
      and(
        eq(householdMember.householdId, householdId),
        eq(householdMember.role, "partner"),
        chosenId === undefined ? undefined : eq(householdMember.userId, chosenId),
      ),
    )
    // eslint-disable-next-line no-restricted-syntax -- membership has no seq, and joining is what's asked; id breaks ties.
    .orderBy(asc(householdMember.createdAt), asc(user.id))
    .limit(1);
  return partner ?? (chosenId === undefined ? undefined : null);
}

/** Why Delete Household was refused: there's no such Household, or its name wasn't typed exactly to confirm it. */
export type DeleteHouseholdFailure = { error: "not_found" } | { error: "name_mismatch" };

/**
 * An Administrator deletes the Household, every record in it and every user in it, confirmed by typing its name
 * (`householdName`). The Household is locked and its people read under the lock, so whoever is in it at the moment
 * of the delete goes with it, and each of them is emailed once it's made.
 */
export async function deleteHousehold(
  db: Database,
  by: ActingAdministrator,
  householdId: string,
  { name }: AdministratorDeleteHousehold,
  mail: InviteMail,
): Promise<{ deleted: true } | DeleteHouseholdFailure> {
  const result = await db.transaction(async (tx): Promise<DeletedAccount[] | DeleteHouseholdFailure> => {
    const { household, householdMember, user } = schema;
    const [found] = await tx.select({ id: household.id }).from(household).where(eq(household.id, householdId)).for("update");
    if (!found) return { error: "not_found" };
    // Read before the delete, which takes their memberships with it.
    const people = await tx
      .select({ id: user.id, name: user.name, email: user.email, role: householdMember.role })
      .from(householdMember)
      .innerJoin(user, eq(user.id, householdMember.userId))
      .where(eq(householdMember.householdId, householdId))
      .orderBy(asc(user.email));
    const expected = householdName(people.find((person) => person.role === "owner")?.name ?? null);
    if (name !== expected) return { error: "name_mismatch" };

    await deleteHouseholdAndRecords(tx, householdId);
    for (const person of people) await deleteUserAccount(tx, person.id);
    const label = `${expected} (${people.map((person) => person.email).join(", ")})`;
    await recordAction(tx, by, "deleted_household", { label, id: householdId });
    return people.map(({ email }) => ({ email, householdDeleted: true }));
  });
  if ("error" in result) return result;
  await sendDeletedAccountEmails(mail, result);
  return { deleted: true };
}

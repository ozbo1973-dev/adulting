import { schema, type Database } from "@adulting/database";
import type { AdministratorDeleteHousehold, AdministratorDeleteUser } from "@adulting/validation";
import { eq } from "drizzle-orm";
import { recordAction, type ActingAdministrator } from "./action-log";
import { handOwnershipTo, householdName, peopleOf, sendMadeOwnerEmails, type ManagedPerson } from "./household-administration";
import { sendNotices, type AppMailer } from "./email";
import { lockHousehold } from "./households";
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
export async function sendDeletedAccountEmails(mail: AppMailer, accounts: DeletedAccount[]) {
  const emails = accounts.map(({ email, householdDeleted }) => ({
    to: email,
    subject: "Your Adulting account was deleted",
    text: `An Administrator deleted your Adulting account. You can no longer sign in with it.

${householdDeleted ? "Your Household and all its records were deleted with it." : "Your Household's records stay with the rest of its people."}
`,
  }));
  await sendNotices(mail, emails, "about a deleted account");
}

/**
 * Why Delete user was refused: they're not in that Household, their email wasn't typed exactly to confirm it, or
 * they're its Owner and the Partner chosen to take over from them isn't one of its Partners.
 */
export type DeleteUserFailure = { error: "not_found" } | { error: "email_mismatch" } | { error: "new_owner_not_a_partner" };

/** What a Delete user did, for its emails: whose account went, and who was made Owner in their place, if anyone. */
type UserDeletion = { account: DeletedAccount; newOwner?: { name: string; email: string } };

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
  mail: AppMailer,
): Promise<{ deleted: true } | DeleteUserFailure> {
  const result = await db.transaction(async (tx): Promise<UserDeletion | DeleteUserFailure> => {
    await lockHousehold(tx, householdId);
    const people = await peopleOf(tx, householdId);
    const person = people.find((someone) => someone.id === userId);
    if (!person) return { error: "not_found" };
    if (person.email !== email) return { error: "email_mismatch" };
    const isOwner = person.role === "owner";
    const newOwner = isOwner ? successorAmong(people, newOwnerId) : undefined;
    if (newOwner === null) return { error: "new_owner_not_a_partner" };

    if (newOwner) await handOwnershipTo(tx, people, newOwner.id);
    else if (isOwner) await deleteHouseholdAndRecords(tx, householdId);
    await deleteUserAccount(tx, userId);
    const label = newOwner ? `${person.email} (new Owner ${newOwner.email})` : person.email;
    await recordAction(tx, by, "deleted_user", { label, id: userId });
    return { account: { email: person.email, householdDeleted: isOwner && !newOwner }, newOwner };
  });
  if ("error" in result) return result;
  await sendDeletedAccountEmails(mail, [result.account]);
  if (result.newOwner) await sendMadeOwnerEmails(mail, { owner: result.newOwner, previousOwnerEmail: undefined });
  return { deleted: true };
}

/**
 * The Partner among the Household's `people` to make Owner in place of its Owner: `chosenId` if that's one of its
 * Partners (null if not), or with none chosen the Partner who joined it first, or undefined if it has no Partners.
 */
function successorAmong(people: ManagedPerson[], chosenId: string | undefined) {
  const partners = people.filter((person) => person.role === "partner");
  if (chosenId !== undefined) return partners.find((partner) => partner.id === chosenId) ?? null;
  // Joined at the same moment, the one first by email: a key that's unique and means something.
  return [...partners].sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime() || a.email.localeCompare(b.email))[0];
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
  mail: AppMailer,
): Promise<{ deleted: true } | DeleteHouseholdFailure> {
  const result = await db.transaction(async (tx): Promise<DeletedAccount[] | DeleteHouseholdFailure> => {
    const { household } = schema;
    const [found] = await tx.select({ id: household.id }).from(household).where(eq(household.id, householdId)).for("update");
    if (!found) return { error: "not_found" };
    // Read before the delete, which takes their memberships with it.
    const people = await peopleOf(tx, householdId);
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

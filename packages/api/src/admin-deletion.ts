import { schema, type Database } from "@adulting/database";
import type { AdminDeleteUser } from "@adulting/validation";
import { eq } from "drizzle-orm";
import { recordAction, type ActingAdministrator } from "./action-log";
import type { InviteMail } from "./household-invites";
import { householdOf, lockHousehold, peopleIn } from "./households";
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
 * they're its Owner and it has Partners, whom deleting them would leave with no Owner.
 */
export type DeleteUserFailure = { error: "not_found" } | { error: "email_mismatch" } | { error: "has_partners" };

/**
 * An Administrator deletes someone in the Household, confirmed by typing their email. A Partner is just removed, and
 * the Household and its records carry on. An Owner with no Partners goes along with their Household and its records.
 * The Household is locked and its people checked again first, so someone joining meanwhile isn't deleted with it.
 */
export async function deleteUser(
  db: Database,
  by: ActingAdministrator,
  householdId: string,
  { userId, email }: AdminDeleteUser,
  mail: InviteMail,
): Promise<{ deleted: true } | DeleteUserFailure> {
  const result = await db.transaction(async (tx): Promise<DeletedAccount | DeleteUserFailure> => {
    await lockHousehold(tx, householdId);
    const membership = await householdOf(tx, userId);
    if (membership?.id !== householdId) return { error: "not_found" };
    const [person] = await tx.select({ email: schema.user.email }).from(schema.user).where(eq(schema.user.id, userId));
    if (person!.email !== email) return { error: "email_mismatch" };
    const householdDeleted = membership.role === "owner";
    if (householdDeleted && (await peopleIn(tx, householdId)) > 1) return { error: "has_partners" };

    if (householdDeleted) await deleteHouseholdAndRecords(tx, householdId);
    await deleteUserAccount(tx, userId);
    await recordAction(tx, by, "deleted_user", { label: person!.email, id: userId });
    return { email: person!.email, householdDeleted };
  });
  if ("error" in result) return result;
  await sendDeletedAccountEmails(mail, [result]);
  return { deleted: true };
}

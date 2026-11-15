import { schema, type Database } from "@adulting/database";
import type { HouseholdInviteAccept, HouseholdInviteCreate } from "@adulting/validation";
import { and, asc, desc, eq, gt, inArray, isNull, lte, sql } from "drizzle-orm";
import { whoseEmail } from "./administrators";
import { syncCalendarEvents, type CalendarProviders } from "./calendar-sync";
import type { SendEmail } from "./email";
import { unlessTaken } from "./failure";
import { moveMember } from "./household-move";
import { recordTables } from "./household-tables";
import { ensureHousehold, householdOf, lockAsOwner, peopleIn, type Caller, type CallersHousehold } from "./households";
import { hashOfInviteToken, newInviteToken } from "./invite-token";
import type { Writer } from "./writer";

const invite = schema.householdInvite;

/** How long an invite's link works, from when it's sent. */
const INVITE_LIFETIME_MS = 7 * 86_400_000;

/** What emailing an invite takes: the sender, and the app's origin for the link. */
export type InviteMail = { sendEmail: SendEmail; appUrl: string };

export type HouseholdPerson = { userId: string; name: string; email: string; role: schema.HouseholdRole };
export type PendingInvite = { id: string; email: string; expiresAt: Date };

/** The Household's Settings section: who's in it, and who's been invited. */
export type HouseholdDetails = { role: schema.HouseholdRole; members: HouseholdPerson[]; invites: PendingInvite[] };

export type InviteFailure =
  | { error: "owner_only" }
  | { error: "not_found" }
  | { error: "already_in_household" }
  | { error: "already_invited" }
  | { error: "administrator_email" }
  | { error: "email_failed" };

/** An invite whose link still works: neither accepted nor cancelled, and not past its expiry. */
export const isPending = () => and(isNull(invite.acceptedAt), isNull(invite.cancelledAt), gt(invite.expiresAt, new Date()));

function newToken() {
  const token = newInviteToken();
  return { token, tokenHash: hashOfInviteToken(token), expiresAt: new Date(Date.now() + INVITE_LIFETIME_MS) };
}

/** Everyone in the Household, the Owner first and then by name, and its pending invites. */
export async function getHouseholdDetails(db: Database, { householdId, role }: Caller): Promise<HouseholdDetails> {
  const [members, invites] = await Promise.all([
    db
      .select({ userId: schema.householdMember.userId, name: schema.user.name, email: schema.user.email, role: schema.householdMember.role })
      .from(schema.householdMember)
      .innerJoin(schema.user, eq(schema.user.id, schema.householdMember.userId))
      .where(eq(schema.householdMember.householdId, householdId))
      .orderBy(desc(eq(schema.householdMember.role, "owner")), asc(schema.user.name), asc(schema.user.id)),
    db
      .select({ id: invite.id, email: invite.email, expiresAt: invite.expiresAt })
      .from(invite)
      .where(and(eq(invite.householdId, householdId), isPending()))
      // Unique among a Household's pending invites.
      .orderBy(asc(invite.email)),
  ]);
  return { role, members, invites };
}

async function isInHousehold(db: Writer, householdId: string, email: string) {
  const [row] = await db
    .select({ userId: schema.householdMember.userId })
    .from(schema.householdMember)
    .innerJoin(schema.user, eq(schema.user.id, schema.householdMember.userId))
    .where(and(eq(schema.householdMember.householdId, householdId), eq(sql`lower(${schema.user.email})`, email)));
  return row !== undefined;
}

async function sendInvite(mail: InviteMail, to: string, inviterName: string, token: string): Promise<{ error: "email_failed" } | undefined> {
  const link = `${mail.appUrl}/invite/${token}`;
  const text = `${inviterName} invited you to share their Household on Adulting.\n\nAccept by opening this link within 7 days:\n\n${link}\n\nIf you weren't expecting this, ignore this email.`;
  try {
    await mail.sendEmail({ to, subject: `${inviterName} invited you to their Adulting Household`, text });
    return undefined;
  } catch (error) {
    console.error("Couldn't send a Household invite", error);
    return { error: "email_failed" };
  }
}

/** Invites `email` to the Household and emails them its link. */
export async function inviteToHousehold(
  db: Database,
  caller: Caller,
  { email }: HouseholdInviteCreate,
  mail: InviteMail,
): Promise<PendingInvite | InviteFailure> {
  const { householdId, name: inviterName } = caller;
  const { token, tokenHash, expiresAt } = newToken();
  const result = await db.transaction(async (tx): Promise<PendingInvite | InviteFailure> => {
    if (!(await lockAsOwner(tx, caller))) return { error: "owner_only" };
    if (await isInHousehold(tx, householdId, email)) return { error: "already_in_household" };
    // An Administrator isn't in any Household, and their email is never also a user's.
    if ((await whoseEmail(tx, email)) === "administrator") return { error: "administrator_email" };
    // An expired invite no longer counts as pending, but the unique index can't know that.
    await tx
      .update(invite)
      .set({ cancelledAt: new Date() })
      .where(
        and(
          eq(invite.householdId, householdId),
          eq(invite.email, email),
          isNull(invite.acceptedAt),
          isNull(invite.cancelledAt),
          lte(invite.expiresAt, new Date()),
        ),
      );
    return unlessTaken("household_invite_pending_idx", { error: "already_invited" } as const, async () => {
      const [row] = await tx
        .insert(invite)
        .values({ householdId, email, tokenHash, expiresAt })
        .returning({ id: invite.id, email: invite.email, expiresAt: invite.expiresAt });
      return row!;
    });
  });
  if ("error" in result) return result;
  return (await sendInvite(mail, result.email, inviterName, token)) ?? result;
}

/** Sends a new link for a pending invite, restarting its 7 days; the old link stops working. */
export async function resendInvite(db: Database, caller: Caller, id: string, mail: InviteMail): Promise<PendingInvite | InviteFailure> {
  const { token, tokenHash, expiresAt } = newToken();
  const result = await db.transaction(async (tx): Promise<PendingInvite | InviteFailure> => {
    if (!(await lockAsOwner(tx, caller))) return { error: "owner_only" };
    const [row] = await tx
      .update(invite)
      .set({ tokenHash, expiresAt })
      .where(and(eq(invite.id, id), eq(invite.householdId, caller.householdId), isPending()))
      .returning({ id: invite.id, email: invite.email, expiresAt: invite.expiresAt });
    return row ?? { error: "not_found" };
  });
  if ("error" in result) return result;
  return (await sendInvite(mail, result.email, caller.name, token)) ?? result;
}

/** Cancels a pending invite, after which its link no longer works. */
export async function cancelInvite(db: Database, caller: Caller, id: string): Promise<{ cancelled: true } | InviteFailure> {
  return db.transaction(async (tx): Promise<{ cancelled: true } | InviteFailure> => {
    if (!(await lockAsOwner(tx, caller))) return { error: "owner_only" };
    const rows = await tx
      .update(invite)
      .set({ cancelledAt: new Date() })
      .where(and(eq(invite.id, id), eq(invite.householdId, caller.householdId), isPending()))
      .returning({ id: invite.id });
    return rows.length > 0 ? { cancelled: true } : { error: "not_found" };
  });
}

// Accepting.

/** What an invitee gets told about their own Household before they join; null when nothing is lost. */
export type JoinWarning = "delete_records" | "leave_household" | null;

export type InviteAcceptFailure =
  | { error: "invite_unusable" }
  | { error: "wrong_email"; email: string }
  | { error: "email_not_verified" }
  | { error: "has_partners" }
  | { error: "confirmation_required"; warning: Exclude<JoinWarning, null> };

/** The person opening an invite. */
export type Invitee = { id: string; email: string; emailVerified: boolean };

/** What the invite page shows. `sign_in` is for someone not signed in, who then signs in or up with `email`. */
export type InviteView =
  | { status: "unusable" }
  | { status: "sign_in"; email: string; ownerName: string }
  | { status: "wrong_email"; email: string }
  | { status: "unverified"; email: string }
  | { status: "has_partners"; email: string; ownerName: string }
  | { status: "ready"; email: string; ownerName: string; warning: JoinWarning };

type InviteRow = typeof invite.$inferSelect;

/**
 * The tables an invitee's records are in, whose rows they're warned will be deleted. Not the Budget, which everyone
 * gets, empty, on first looking at it: what's in it is in tables of its own.
 */
const warnedOfTables = recordTables.filter(({ table }) => table !== schema.budget);

async function hasRecords(db: Writer, householdId: string) {
  for (const { table, column } of warnedOfTables) {
    const [row] = await db.select({ found: sql`1` }).from(table).where(eq(column, householdId)).limit(1);
    if (row) return true;
  }
  return false;
}

const isUsable = (row: InviteRow) => row.acceptedAt === null && row.cancelledAt === null && row.expiresAt > new Date();

/** Why `invitee`, in `own`, can't accept the invite, or what joining will cost them. */
async function assess(
  db: Writer,
  row: InviteRow,
  invitee: Invitee,
  own: CallersHousehold,
): Promise<{ warning: JoinWarning } | Exclude<InviteAcceptFailure, { error: "confirmation_required" }>> {
  if (invitee.email.toLowerCase() !== row.email) return { error: "wrong_email", email: row.email };
  if (!invitee.emailVerified) return { error: "email_not_verified" };
  if (own.id === row.householdId) return { error: "invite_unusable" };
  if (own.role === "partner") return { warning: "leave_household" };
  if ((await peopleIn(db, own.id)) > 1) return { error: "has_partners" };
  return { warning: (await hasRecords(db, own.id)) ? "delete_records" : null };
}

/** What the invite page shows for `token`, to the signed-in `invitee` or to someone signed out. */
export async function describeInvite(db: Database, token: string, invitee: Invitee | undefined): Promise<InviteView> {
  const [row] = await db.select().from(invite).where(eq(invite.tokenHash, hashOfInviteToken(token)));
  if (!row || !isUsable(row)) return { status: "unusable" };
  const [owner] = await db
    .select({ name: schema.user.name })
    .from(schema.householdMember)
    .innerJoin(schema.user, eq(schema.user.id, schema.householdMember.userId))
    .where(and(eq(schema.householdMember.householdId, row.householdId), eq(schema.householdMember.role, "owner")));
  const ownerName = owner?.name ?? "Someone";
  const { email } = row;
  if (!invitee) return { status: "sign_in", email, ownerName };
  const assessed = await assess(db, row, invitee, await ensureHousehold(db, invitee.id));
  if ("warning" in assessed) return { status: "ready", email, ownerName, warning: assessed.warning };
  switch (assessed.error) {
    case "invite_unusable":
      return { status: "unusable" };
    case "wrong_email":
      return { status: "wrong_email", email };
    case "email_not_verified":
      return { status: "unverified", email };
    case "has_partners":
      return { status: "has_partners", email, ownerName };
  }
}

/**
 * Accepts an invite for `user`, moving them into its Household after checking the link and, if they'd lose anything,
 * that they've confirmed. Their own Household and records are deleted if they're its only person. Either way the
 * Calendar Events of the Appointments they no longer have are then deleted from their calendars.
 */
export async function acceptInvite(
  db: Database,
  user: Invitee,
  { token, confirmed }: HouseholdInviteAccept,
  providers?: CalendarProviders,
): Promise<{ joined: true; householdId: string } | InviteAcceptFailure> {
  await ensureHousehold(db, user.id);
  const outcome = await db.transaction(async (tx): Promise<InviteAcceptFailure | { householdId: string }> => {
    const isTheInvite = eq(invite.tokenHash, hashOfInviteToken(token));
    // An invite's Household never changes, so it can be read before anything is locked.
    const [found] = await tx.select({ householdId: invite.householdId }).from(invite).where(isTheInvite);
    if (!found) return { error: "invite_unusable" };
    const own = (await householdOf(tx, user.id))!;
    // Both Households, in a fixed order: neither can be deleted, or gain a Partner, while this is decided. They're
    // locked before the invite, as resending or cancelling it does, so that neither waits on the other forever.
    await tx
      .select({ id: schema.household.id })
      .from(schema.household)
      .where(inArray(schema.household.id, [own.id, found.householdId]))
      .orderBy(asc(schema.household.id))
      .for("update");
    const [row] = await tx.select().from(invite).where(isTheInvite).for("update");
    if (!row || !isUsable(row)) return { error: "invite_unusable" };
    const current = (await householdOf(tx, user.id))!;
    const assessed = await assess(tx, row, user, current);
    if (!("warning" in assessed)) return assessed;
    if (assessed.warning !== null && !confirmed) return { error: "confirmation_required", warning: assessed.warning };
    const householdId = await moveMember(tx, user.id, current, { join: row.householdId });
    await tx.update(invite).set({ acceptedAt: new Date() }).where(eq(invite.id, row.id));
    return { householdId };
  });
  if ("error" in outcome) return outcome;

  if (providers) {
    try {
      // The deletes just recorded, now theirs as someone in the Household they've joined.
      await syncCalendarEvents(db, providers, outcome.householdId, null, null);
    } catch (error) {
      // They've joined; a delete left undone is retried with the Household's next Appointment change.
      console.error("Couldn't delete a Calendar Event on joining a Household", error);
    }
  }
  return { joined: true, householdId: outcome.householdId };
}

import { schema, type Database } from "@adulting/database";
import type { HouseholdInviteAccept, HouseholdInviteCreate } from "@adulting/validation";
import { and, asc, eq, gt, inArray, is, isNull, lte, sql } from "drizzle-orm";
import { getTableConfig, PgTable, type PgColumn } from "drizzle-orm/pg-core";
import { createHash, randomBytes } from "node:crypto";
import { scheduleAppointmentReminders } from "./appointment-reminders";
import { recordCalendarWrites, syncCalendarEvents, type CalendarProviders } from "./calendar-sync";
import { scheduleDueDateReminders } from "./due-date-reminders";
import type { SendEmail } from "./email";
import { unlessTaken } from "./failure";
import { ensureHousehold, householdOf, type Caller, type CallersHousehold } from "./households";
import { scheduleMaintenanceReminders } from "./maintenance-reminders";
import type { Writer } from "./writer";

const invite = schema.householdInvite;
const event = schema.calendarEvent;

/** How long an invite's link works, from when it's sent. */
const INVITE_LIFETIME_MS = 7 * 86_400_000;

/** What emailing an invite takes: the sender, and the app's origin for the link. */
export type InviteMail = { sendEmail: SendEmail; appUrl: string };

export type HouseholdPerson = { name: string; email: string; role: schema.HouseholdRole };
export type PendingInvite = { id: string; email: string; expiresAt: Date };

/** The Household's Settings section: who's in it, and who's been invited. */
export type HouseholdDetails = { role: schema.HouseholdRole; members: HouseholdPerson[]; invites: PendingInvite[] };

export type InviteFailure =
  | { error: "not_found" }
  | { error: "already_in_household" }
  | { error: "already_invited" }
  | { error: "email_failed" };

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

/** An invite whose link still works: neither accepted nor cancelled, and not past its expiry. */
const isPending = () => and(isNull(invite.acceptedAt), isNull(invite.cancelledAt), gt(invite.expiresAt, new Date()));

function newToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashOf(token), expiresAt: new Date(Date.now() + INVITE_LIFETIME_MS) };
}

/** Everyone in the Household, the Owner first, and its pending invites. */
export async function getHouseholdDetails(db: Database, household: CallersHousehold): Promise<HouseholdDetails> {
  const [members, invites] = await Promise.all([
    db
      .select({ name: schema.user.name, email: schema.user.email, role: schema.householdMember.role })
      .from(schema.householdMember)
      .innerJoin(schema.user, eq(schema.user.id, schema.householdMember.userId))
      .where(eq(schema.householdMember.householdId, household.id))
      .orderBy(asc(schema.householdMember.role), asc(schema.user.name), asc(schema.user.id)),
    db
      .select({ id: invite.id, email: invite.email, expiresAt: invite.expiresAt })
      .from(invite)
      .where(and(eq(invite.householdId, household.id), isPending()))
      // Unique among a Household's pending invites.
      .orderBy(asc(invite.email)),
  ]);
  return { role: household.role, members, invites };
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
  { householdId }: Pick<Caller, "householdId">,
  inviterName: string,
  { email }: HouseholdInviteCreate,
  mail: InviteMail,
): Promise<PendingInvite | InviteFailure> {
  const { token, tokenHash, expiresAt } = newToken();
  const result = await db.transaction(async (tx): Promise<PendingInvite | InviteFailure> => {
    if (await isInHousehold(tx, householdId, email)) return { error: "already_in_household" };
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
export async function resendInvite(
  db: Database,
  { householdId }: Pick<Caller, "householdId">,
  inviterName: string,
  id: string,
  mail: InviteMail,
): Promise<PendingInvite | InviteFailure> {
  const { token, tokenHash, expiresAt } = newToken();
  const [row] = await db
    .update(invite)
    .set({ tokenHash, expiresAt })
    .where(and(eq(invite.id, id), eq(invite.householdId, householdId), isPending()))
    .returning({ id: invite.id, email: invite.email, expiresAt: invite.expiresAt });
  if (!row) return { error: "not_found" };
  return (await sendInvite(mail, row.email, inviterName, token)) ?? row;
}

/** Cancels a pending invite, after which its link no longer works. */
export async function cancelInvite(
  db: Database,
  { householdId }: Pick<Caller, "householdId">,
  id: string,
): Promise<{ cancelled: true } | InviteFailure> {
  const rows = await db
    .update(invite)
    .set({ cancelledAt: new Date() })
    .where(and(eq(invite.id, id), eq(invite.householdId, householdId), isPending()))
    .returning({ id: invite.id });
  return rows.length > 0 ? { cancelled: true } : { error: "not_found" };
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

/** Tables with a Household's rows that aren't records of its own: its people and invites, the empty Budget everyone gets on first look, and sends derived from its records. */
const NOT_RECORDS: PgTable[] = [schema.householdMember, schema.householdInvite, schema.budget, schema.reminderDelivery];

/** The `household_id` column of every table holding a Household's records. A new such table is included without being listed here. */
const recordColumns = (Object.values(schema) as unknown[])
  .filter((value): value is PgTable => is(value, PgTable))
  .filter((table) => !NOT_RECORDS.includes(table))
  .flatMap((table) => {
    const { foreignKeys, columns } = getTableConfig(table);
    const column = columns.find(({ name }) => name === "household_id");
    return column && foreignKeys.some((fk) => fk.reference().foreignTable === schema.household) ? [{ table, column: column as PgColumn }] : [];
  });

async function hasRecords(db: Writer, householdId: string) {
  for (const { table, column } of recordColumns) {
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
  const people = await db
    .select({ userId: schema.householdMember.userId })
    .from(schema.householdMember)
    .where(eq(schema.householdMember.householdId, own.id));
  if (people.length > 1) return { error: "has_partners" };
  return { warning: (await hasRecords(db, own.id)) ? "delete_records" : null };
}

/** What the invite page shows for `token`, to the signed-in `invitee` or to someone signed out. */
export async function describeInvite(db: Database, token: string, invitee: Invitee | undefined): Promise<InviteView> {
  const [row] = await db.select().from(invite).where(eq(invite.tokenHash, hashOf(token)));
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

/** Moves the user from the Household they're in into the one they've been invited to, in `tx`. */
async function join(tx: Writer, userId: string, own: CallersHousehold, row: InviteRow) {
  const ownersOwn = own.role === "owner";
  const appointmentIds = ownersOwn
    ? (await tx.select({ id: schema.appointment.id }).from(schema.appointment).where(eq(schema.appointment.householdId, own.id))).map(({ id }) => id)
    : [];

  if (ownersOwn) {
    // Deleting the Household takes its Appointments, but a calendar's events need telling, as deleting one does.
    for (const id of appointmentIds) await recordCalendarWrites(tx, userId, id, { cancelled: true, deleted: true });
    // An event already deleted (a cancelled Appointment's) needs no write, and nothing else clears its row.
    if (appointmentIds.length > 0) {
      await tx.delete(event).where(and(inArray(event.appointmentId, appointmentIds), eq(event.op, "delete"), eq(event.state, "done")));
    }
  } else {
    // The Household and its Appointments go on, without the leaver: their Reminders of it go, and their Calendar
    // Events are deleted from their calendar. Each row stays, not wanted, until the provider has done that.
    await tx.delete(schema.reminder).where(and(eq(schema.reminder.userId, userId), eq(schema.reminder.householdId, own.id)));
    await tx
      .delete(schema.reminderDelivery)
      .where(and(eq(schema.reminderDelivery.userId, userId), eq(schema.reminderDelivery.householdId, own.id)));
    await tx.update(event).set({ wanted: false, op: "delete", state: "pending", revision: sql`${event.revision} + 1` }).where(
      and(
        eq(event.userId, userId),
        inArray(
          event.appointmentId,
          tx.select({ id: schema.appointment.id }).from(schema.appointment).where(eq(schema.appointment.householdId, own.id)),
        ),
      ),
    );
  }

  // Stamped here, not by the database, as it's the clock Reminders' send times are worked out on.
  await tx
    .update(schema.householdMember)
    .set({ householdId: row.householdId, role: "partner", createdAt: new Date() })
    .where(eq(schema.householdMember.userId, userId));
  if (ownersOwn) await tx.delete(schema.household).where(eq(schema.household.id, own.id));
  await tx.update(invite).set({ acceptedAt: new Date() }).where(eq(invite.id, row.id));

  // The new person's sends, due only after the moment they joined.
  await scheduleAppointmentReminders(tx, row.householdId, "all");
  await scheduleMaintenanceReminders(tx, row.householdId, "all", { reading: false });
  await scheduleDueDateReminders(tx, row.householdId, "all");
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
    const [row] = await tx.select().from(invite).where(eq(invite.tokenHash, hashOf(token))).for("update");
    if (!row || !isUsable(row)) return { error: "invite_unusable" };
    const own = (await householdOf(tx, user.id))!;
    // Both Households, in a fixed order: neither can be deleted, or gain a Partner, while this is decided.
    await tx
      .select({ id: schema.household.id })
      .from(schema.household)
      .where(inArray(schema.household.id, [own.id, row.householdId]))
      .orderBy(asc(schema.household.id))
      .for("update");
    const current = (await householdOf(tx, user.id))!;
    const assessed = await assess(tx, row, user, current);
    if (!("warning" in assessed)) return assessed;
    if (assessed.warning !== null && !confirmed) return { error: "confirmation_required", warning: assessed.warning };
    await join(tx, user.id, current, row);
    return { householdId: row.householdId };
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

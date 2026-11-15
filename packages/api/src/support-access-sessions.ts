import { schema, type Database } from "@adulting/database";
import { eq } from "drizzle-orm";
import { recordAction, type ActingAdministrator } from "./action-log";
import { isAdministrator } from "./administrators";
import type { Auth } from "./auth";
import type { InviteMail } from "./household-invites";
import { noteSupportAccessUsed, sendSupportAccessUsedEmail, type SupportAccessUse } from "./support-access-notice";
import { endSupportAccessSessions, getSupportAccess } from "./support-access";
import type { Writer } from "./writer";

/*
 * A Support Access session is the `admin` plugin's impersonation session (ADR 0007): a session row for the user with
 * `impersonatedBy` set to the Administrator's id, while the Administrator's own session waits in a signed cookie.
 * Whether the user's Support Access is on is our check, made here before the plugin is asked, and again on every request
 * (`requireSession`). The plugin's endpoints stay switched off over HTTP; these functions call them server-side.
 * However it ends, the session row is deleted and the ending recorded (`endSupportAccessSessions`).
 */

export type StartSupportAccessSessionFailure = { error: "not_found" } | { error: "support_access_off" };

/** Who an Administrator is viewing Adulting as. */
export type ViewedUser = { id: string; name: string };

/** The result of starting or ending a session: the cookies to answer with (`Set-Cookie`), and its body. */
export type SessionSwitch<T> = { headers: Headers; body: T };

/**
 * A signed-in session as Support Access reads it: whose it is, and the Administrator using it (`impersonatedBy`) when
 * it's a Support Access session.
 */
export type SupportAccessSession = {
  user: { id: string; email: string };
  session: { token: string; impersonatedBy?: string | null };
};

/**
 * Starts `by` using Adulting as `userId`, if that user's Support Access is on. `headers` are the Administrator's
 * request's (their session cookie). The session lasts until the Support Access ends, and starting is recorded. The
 * user is told, by email and with a banner on their next page load.
 */
export async function startSupportAccessSession(
  db: Database,
  auth: Auth,
  by: ActingAdministrator & { name: string },
  userId: string,
  headers: Headers,
  mail: InviteMail,
): Promise<SessionSwitch<{ user: ViewedUser }> | StartSupportAccessSessionFailure> {
  const [user] = await db
    .select({ id: schema.user.id, name: schema.user.name, email: schema.user.email, role: schema.user.role })
    .from(schema.user)
    .where(eq(schema.user.id, userId));
  if (!user || isAdministrator(user)) return { error: "not_found" };
  const { endsAt } = await getSupportAccess(db, userId);
  if (!endsAt) return { error: "support_access_off" };

  const started = await auth.api.impersonateUser({ body: { userId }, headers, returnHeaders: true });
  const use: SupportAccessUse = { user, administratorName: by.name, at: new Date() };
  await db.transaction(async (tx) => {
    // The plugin gives every session the same length; this one ends with the user's Support Access.
    await tx.update(schema.session).set({ expiresAt: endsAt }).where(eq(schema.session.token, started.response.session.token));
    await recordAction(tx, by, "started_support_access", { label: user.email, id: user.id });
    await noteSupportAccessUsed(tx, use);
  });
  await sendSupportAccessUsedEmail(db, mail, use);
  return { headers: started.headers, body: { user: { id: user.id, name: user.name } } };
}

/**
 * Ends `viewing` if it's a Support Access session whose Support Access is no longer on, whatever its session row says,
 * and answers whether it did. A user's own session is never ended here.
 */
export async function endIfSupportAccessOver(db: Writer, viewing: SupportAccessSession, now = new Date()): Promise<boolean> {
  if (!viewing.session.impersonatedBy) return false;
  if ((await getSupportAccess(db, viewing.user.id, now)).endsAt) return false;
  await endSupportAccessSessions(db, eq(schema.session.token, viewing.session.token));
  return true;
}

/**
 * Ends the Support Access session `viewing` (End in its banner), handing the Administrator back their own session:
 * `headers` are the request's, carrying the cookie the plugin kept it in. The plugin's delete records the ending.
 */
export async function endSupportAccessSession(
  auth: Auth,
  viewing: SupportAccessSession,
  headers: Headers,
): Promise<SessionSwitch<{ ended: true }> | { error: "not_found" }> {
  if (!viewing.session.impersonatedBy) return { error: "not_found" };
  const ended = await auth.api.stopImpersonating({ headers, returnHeaders: true });
  return { headers: ended.headers, body: { ended: true } };
}

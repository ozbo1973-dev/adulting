import { schema, type Database } from "@adulting/database";
import { and, eq, sql } from "drizzle-orm";
import { recordAction, type ActingAdministrator } from "./action-log";
import { ADMINISTRATOR_ROLE } from "./administrators";
import { endSupportAccessSessions } from "./support-access";
import type { Writer } from "./writer";

export type ResetTwoFactorFailure = { error: "not_found" } | { error: "own_two_factor" };

/**
 * Reset 2FA: `by` clears another Administrator's TOTP, for one who has lost their authenticator app, and records it in
 * the Action log. They're signed out, and set TOTP up again at their next sign-in. Nobody resets their own: with one
 * Administrator, the developer script does (`resetAdministratorTwoFactorByEmail`).
 */
export async function resetTwoFactor(
  db: Database,
  by: ActingAdministrator,
  administratorId: string,
): Promise<{ ok: true } | ResetTwoFactorFailure> {
  if (administratorId === by.id) return { error: "own_two_factor" };
  return db.transaction(async (tx) => {
    const [administrator] = await tx
      .select({ id: schema.user.id, email: schema.user.email })
      .from(schema.user)
      .where(and(eq(schema.user.id, administratorId), eq(schema.user.role, ADMINISTRATOR_ROLE)))
      .for("update");
    if (!administrator) return { error: "not_found" } as const;
    await clearTwoFactor(tx, administrator.id);
    await recordAction(tx, by, "reset_two_factor", { label: administrator.email, id: administrator.id });
    return { ok: true } as const;
  });
}

/**
 * The developer script's Reset 2FA, for when there's no other Administrator to do it. Run by nobody signed in, so it
 * isn't in the Action log. Returns null when `email` isn't an Administrator's.
 */
export async function resetAdministratorTwoFactorByEmail(db: Database, email: string): Promise<{ id: string; email: string } | null> {
  return db.transaction(async (tx) => {
    const [administrator] = await tx
      .select({ id: schema.user.id, email: schema.user.email })
      .from(schema.user)
      .where(and(eq(sql`lower(${schema.user.email})`, email.trim().toLowerCase()), eq(schema.user.role, ADMINISTRATOR_ROLE)))
      .for("update");
    if (!administrator) return null;
    await clearTwoFactor(tx, administrator.id);
    return administrator;
  });
}

/**
 * Takes away an Administrator's TOTP and signs them out everywhere, ending any Support Access session they're using.
 * Their next sign-in is by password alone, after which the admin area sends them to set TOTP up again. (No
 * trusted-device rows exist to clear: sign-in never trusts one.)
 */
async function clearTwoFactor(tx: Writer, userId: string) {
  await tx.delete(schema.twoFactor).where(eq(schema.twoFactor.userId, userId));
  await tx.update(schema.user).set({ twoFactorEnabled: false }).where(eq(schema.user.id, userId));
  await endSupportAccessSessions(tx, eq(schema.session.impersonatedBy, userId));
  await tx.delete(schema.session).where(eq(schema.session.userId, userId));
}

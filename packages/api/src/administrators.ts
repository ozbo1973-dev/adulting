import { randomBytes } from "node:crypto";
import { schema, type Database } from "@adulting/database";
import { administratorAddSchema, passwordSchema, type AdministratorAdd, type AdministratorRemove } from "@adulting/validation";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { recordAction, type ActingAdministrator } from "./action-log";
import type { Auth } from "./auth";
import type { AppMailer } from "./email";
import { endSupportAccessSessions } from "./support-access";
import type { Writer } from "./writer";

/** The `admin` plugin's role for an Administrator (ADR 0007). Everyone else's is "user", or null from before the plugin. */
export const ADMINISTRATOR_ROLE = "admin";

/** Whether `user` is an Administrator: someone who runs Adulting itself, and isn't in any Household. */
export function isAdministrator(user: { id: string; role?: unknown }) {
  return user.role === ADMINISTRATOR_ROLE;
}

/**
 * Who already has `email`, in any case: an Administrator, a user, or nobody (null). Users and Administrators are rows of
 * the one `user` table, so an email is never both, and an Administrator's is never any user's.
 */
export async function whoseEmail(db: Writer, email: string): Promise<"administrator" | "user" | null> {
  const [row] = await db
    .select({ role: schema.user.role })
    .from(schema.user)
    .where(eq(sql`lower(${schema.user.email})`, email.trim().toLowerCase()));
  if (!row) return null;
  return row.role === ADMINISTRATOR_ROLE ? "administrator" : "user";
}

/** Whether an OAuth sign-in, sign-up or link is for an Administrator: the user it's onto (`id`), else whoever has `email`. */
export async function isForAdministrator(db: Writer, user: { id?: string; email?: string | null }) {
  if (user.id) {
    const [row] = await db.select({ role: schema.user.role }).from(schema.user).where(eq(schema.user.id, user.id));
    return row?.role === ADMINISTRATOR_ROLE;
  }
  return user.email ? (await whoseEmail(db, user.email)) === "administrator" : false;
}

export const administratorInputSchema = z.object({
  name: z.string().trim().min(1),
  email: z.email(),
  password: passwordSchema,
});

export type AdministratorInput = z.input<typeof administratorInputSchema>;

/**
 * Creates an Administrator who signs in with `email` and `password`, their email taken as verified. For the developer
 * script that makes the first one. Created with the role from the start, so the sign-up hook never gives them a Household.
 */
export async function createAdministrator(auth: Auth, input: AdministratorInput) {
  const { name, email, password } = administratorInputSchema.parse(input);
  // Better Auth refuses a taken email too, but without saying whose it is.
  const { internalAdapter } = await auth.$context;
  const taken = await internalAdapter.findUserByEmail(email.toLowerCase());
  if (taken) {
    throw new Error(
      isAdministrator(taken.user)
        ? `${taken.user.email} is already an Administrator.`
        : `${taken.user.email} is already a user's email. An Administrator needs an email no user has.`,
    );
  }
  // Called without headers, the plugin's endpoint trusts the server: no Administrator needs to be signed in.
  const { user } = await auth.api.createUser({
    body: { name, email, password, role: ADMINISTRATOR_ROLE, data: { emailVerified: true } },
  });
  return user;
}

/** An Administrator as the Administrators page lists them. Until they've set up TOTP they can't use the admin area. */
export type ListedAdministrator = { id: string; name: string; email: string; addedAt: Date; twoFactorEnabled: boolean };

/** Every Administrator, by name. */
export async function listAdministrators(db: Database): Promise<ListedAdministrator[]> {
  const rows = await db
    .select({
      id: schema.user.id,
      name: schema.user.name,
      email: schema.user.email,
      addedAt: schema.user.createdAt,
      twoFactorEnabled: schema.user.twoFactorEnabled,
    })
    .from(schema.user)
    .where(eq(schema.user.role, ADMINISTRATOR_ROLE))
    .orderBy(asc(schema.user.name), asc(schema.user.email));
  return rows.map((row) => ({ ...row, twoFactorEnabled: row.twoFactorEnabled ?? false }));
}

/** How long a new Administrator's set-password link works. */
const SET_PASSWORD_LINK_LIFETIME_MS = 7 * 86_400_000;

/**
 * Why Remove Administrator was refused: they're not an Administrator, their email wasn't typed exactly to confirm it,
 * or they're the only one left.
 */
export type RemoveAdministratorFailure = { error: "not_found" } | { error: "email_mismatch" } | { error: "last_administrator" };

/**
 * Remove Administrator: `by` removes the Administrator `administratorId`, once `email` is exactly theirs, and records
 * it in the Action log. Their
 * account is deleted, so their sessions end and they can't sign in. The last Administrator is never removed: every
 * Administrator's row is locked before they're counted, so of two removals made at once, the second counts after the
 * first has removed someone.
 */
export async function removeAdministrator(
  db: Database,
  by: ActingAdministrator,
  administratorId: string,
  { email }: AdministratorRemove,
): Promise<{ removed: true } | RemoveAdministratorFailure> {
  return db.transaction(async (tx) => {
    // Locked in one order, so two removals wait on each other rather than deadlock.
    const administrators = await tx
      .select({ id: schema.user.id, email: schema.user.email })
      .from(schema.user)
      .where(eq(schema.user.role, ADMINISTRATOR_ROLE))
      .orderBy(asc(schema.user.id))
      .for("update");
    const removing = administrators.find((administrator) => administrator.id === administratorId);
    if (!removing) return { error: "not_found" } as const;
    if (removing.email !== email) return { error: "email_mismatch" } as const;
    if (administrators.length === 1) return { error: "last_administrator" } as const;
    // A Support Access session they were using ends; their own sessions and two-factor secret go with them, by the
    // schema's cascades. The Action log keeps its entries.
    await endSupportAccessSessions(tx, eq(schema.session.impersonatedBy, administratorId));
    await tx.delete(schema.user).where(eq(schema.user.id, administratorId));
    await recordAction(tx, by, "removed_administrator", { label: removing.email, id: removing.id });
    return { removed: true } as const;
  });
}

export type AddAdministratorFailure ={ error: "user_email" } | { error: "administrator_email" } | { error: "email_failed" };

/**
 * Add Administrator: `by` makes `input.email` an Administrator, records it in the Action log, and emails them a link to
 * set a password. They set up TOTP at their first sign-in. Refused for an email that's any user's or Administrator's.
 */
export async function addAdministrator(
  db: Database,
  auth: Auth,
  by: ActingAdministrator,
  input: AdministratorAdd,
  mail: AppMailer,
): Promise<{ id: string } | AddAdministratorFailure> {
  const { name, email } = administratorAddSchema.parse(input);
  const taken = await emailTakenFailure(db, email);
  if (taken) return taken;
  let user: { id: string };
  try {
    // Without a password: they choose one from the email. Called without headers, the plugin's endpoint trusts the server.
    ({ user } = await auth.api.createUser({ body: { name, email, role: ADMINISTRATOR_ROLE, data: { emailVerified: true } } }));
  } catch (error) {
    // Someone signed up, or was added, with the email since it was checked.
    const takenSince = await emailTakenFailure(db, email);
    if (takenSince) return takenSince;
    throw error;
  }
  await recordAction(db, by, "added_administrator", { label: email, id: user.id });
  try {
    await sendSetPasswordEmail(auth, mail, user.id, email);
  } catch (error) {
    console.error("Couldn't send a new Administrator's set-password email", error);
    return { error: "email_failed" };
  }
  return { id: user.id };
}

async function emailTakenFailure(db: Writer, email: string): Promise<AddAdministratorFailure | undefined> {
  const whose = await whoseEmail(db, email);
  if (whose === "administrator") return { error: "administrator_email" };
  if (whose === "user") return { error: "user_email" };
  return undefined;
}

/**
 * Emails a link to choose a password. It's Better Auth's own reset-password link, which makes the sign-in password of a
 * user who has none, but lasts longer than a reset's and says what it's for.
 */
async function sendSetPasswordEmail(auth: Auth, mail: AppMailer, userId: string, email: string) {
  const token = randomBytes(24).toString("base64url");
  const { internalAdapter } = await auth.$context;
  await internalAdapter.createVerificationValue({
    identifier: `reset-password:${token}`,
    value: userId,
    expiresAt: new Date(Date.now() + SET_PASSWORD_LINK_LIFETIME_MS),
  });
  const link = `${mail.appUrl}/api/auth/reset-password/${token}?callbackURL=${encodeURIComponent("/reset-password")}`;
  await mail.sendEmail({
    to: email,
    subject: "You're an Administrator of Adulting",
    text: `You've been made an Administrator of Adulting.\n\nChoose your password by opening this link within 7 days:\n\n${link}\n\nThen sign in, and set up an authenticator app for the code you'll give at every sign-in.\n\nIf you weren't expecting this, ignore this email.`,
  });
}

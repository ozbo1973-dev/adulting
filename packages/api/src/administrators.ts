import { schema } from "@adulting/database";
import { passwordSchema } from "@adulting/validation";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Auth } from "./auth";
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

import { schema, type Database } from "@adulting/database";
import { passwordSchema } from "@adulting/validation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Auth } from "./auth";

/** The `admin` plugin's role for an Administrator (ADR 0007). Everyone else's is "user", or null from before the plugin. */
export const ADMINISTRATOR_ROLE = "admin";

/** Whether `user` is an Administrator: someone who runs Adulting itself, and isn't in any Household. */
export function isAdministrator(user: { id: string; role?: unknown }) {
  return user.role === ADMINISTRATOR_ROLE;
}

/** Whether the user with `userId` is an Administrator. False for nobody. */
export async function isAdministratorId(db: Database, userId: string) {
  const [row] = await db.select({ role: schema.user.role }).from(schema.user).where(eq(schema.user.id, userId));
  return row?.role === ADMINISTRATOR_ROLE;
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
  // Called without headers, the plugin's endpoint trusts the server: no Administrator needs to be signed in.
  const { user } = await auth.api.createUser({
    body: { name, email, password, role: ADMINISTRATOR_ROLE, data: { emailVerified: true } },
  });
  return user;
}

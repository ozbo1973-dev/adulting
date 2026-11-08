import { schema, type Database } from "@adulting/database";
import { eq, inArray } from "drizzle-orm";
import { createAuth } from "../auth";

/** Fixed dev-only credentials; `pnpm db:seed` prints them. */
export const DEMO_USER = {
  name: "Demo User",
  email: "demo@adulting.local",
  password: "adulting-demo-password",
};

/**
 * Deletes the demo user and its Household, and through `ON DELETE CASCADE` everything they own, then signs it up
 * again through Better Auth so the password is hashed as in a real sign-up. Returns the new user's id.
 */
export async function resetDemoUser(db: Database, secret: string): Promise<string> {
  // The demo inbox doesn't exist: the verification email goes nowhere and the user is marked verified.
  const auth = createAuth({ db, secret, baseURL: "http://localhost:3000", sendEmail: async () => {} });
  const demoHouseholds = db
    .select({ id: schema.householdMember.householdId })
    .from(schema.householdMember)
    .innerJoin(schema.user, eq(schema.user.id, schema.householdMember.userId))
    .where(eq(schema.user.email, DEMO_USER.email));
  await db.delete(schema.household).where(inArray(schema.household.id, demoHouseholds));
  await db.delete(schema.user).where(eq(schema.user.email, DEMO_USER.email));
  const { user } = await auth.api.signUpEmail({ body: DEMO_USER });
  await db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.id, user.id));
  return user.id;
}

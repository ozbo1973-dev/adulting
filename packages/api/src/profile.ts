import { schema, type Database } from "@adulting/database";
import type { ProfileUpdate } from "@adulting/validation";
import { eq } from "drizzle-orm";

export type Profile = { id: string; name: string; email: string };

/** Saves the user's profile changes and returns the profile. */
export async function updateProfile(db: Database, userId: string, update: ProfileUpdate): Promise<Profile> {
  const [profile] = await db
    .update(schema.user)
    .set(update)
    .where(eq(schema.user.id, userId))
    .returning({ id: schema.user.id, name: schema.user.name, email: schema.user.email });
  if (!profile) throw new Error("the signed-in user no longer exists");
  return profile;
}

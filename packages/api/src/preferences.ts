import { schema, type Database } from "@adulting/database";
import { preferencesUpdateSchema, type Preferences, type PreferencesUpdate } from "@adulting/validation";
import { eq } from "drizzle-orm";

// Every preference the contract names, so a new one reads back without being listed here; one without a
// `user_preferences` column fails typecheck below.
const preferenceKeys = Object.keys(preferencesUpdateSchema.shape) as (keyof Preferences)[];

/** A user's preferences; null for any they haven't set. */
export async function getPreferences(db: Database, userId: string): Promise<Preferences> {
  const [row] = await db.select().from(schema.userPreferences).where(eq(schema.userPreferences.userId, userId));
  return Object.fromEntries(preferenceKeys.map((key) => [key, row?.[key] ?? null])) as Preferences;
}

/** Saves the preferences in `update`, leaving the rest as they were, and returns them all. */
export async function updatePreferences(db: Database, userId: string, update: PreferencesUpdate): Promise<Preferences> {
  if (Object.keys(update).length > 0) {
    await db
      .insert(schema.userPreferences)
      .values({ userId, ...update })
      .onConflictDoUpdate({ target: schema.userPreferences.userId, set: update });
  }
  return getPreferences(db, userId);
}

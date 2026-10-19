import { schema, type Database } from "@adulting/database";
import type { Preferences, PreferencesUpdate } from "@adulting/validation";
import { eq } from "drizzle-orm";

/** A user's preferences; null for any they haven't set. */
export async function getPreferences(db: Database, userId: string): Promise<Preferences> {
  const [row] = await db.select().from(schema.userPreferences).where(eq(schema.userPreferences.userId, userId));
  return { timeZone: row?.timeZone ?? null, baselinePromptDismissed: row?.baselinePromptDismissed ?? null };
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

import { schema } from "@adulting/database";
import { calendarDateIn, withDefaults, type EffectivePreferences } from "@adulting/shared";
import { eq } from "drizzle-orm";
import type { Writer } from "./writer";

/** Every preference with its default filled in, and today's date in the user's time zone. */
export type EffectivePreferencesToday = EffectivePreferences & { today: string };

/**
 * A user's preferences as they take effect: each one they haven't set at its default, plus `today`, the
 * calendar date it is now in their time zone. Takes a transaction, for the Reminder schedulers.
 */
export async function effectivePreferences(db: Writer, userId: string): Promise<EffectivePreferencesToday> {
  const [row] = await db.select().from(schema.userPreferences).where(eq(schema.userPreferences.userId, userId));
  const preferences = withDefaults(row ?? null);
  return { ...preferences, today: calendarDateIn(preferences.timeZone) };
}

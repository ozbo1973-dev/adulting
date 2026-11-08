import { schema } from "@adulting/database";
import { calendarDateIn, withDefaults, type EffectivePreferences, type SavedPreferences } from "@adulting/shared";
import { eq, getTableColumns } from "drizzle-orm";
import type { Writer } from "./writer";

/** Every preference with its default filled in, and today's date in the user's time zone. */
export type EffectivePreferencesToday = EffectivePreferences & { today: string };

/** What a user has saved: their personal preferences, and the settings of the Household they're in. */
export async function savedPreferences(db: Writer, userId: string): Promise<NonNullable<SavedPreferences> | null> {
  const [row] = await db
    .select({
      personal: getTableColumns(schema.userPreferences),
      baselinePromptDismissed: schema.household.baselinePromptDismissed,
      dueSoonDays: schema.household.dueSoonDays,
      dueSoonMiles: schema.household.dueSoonMiles,
    })
    .from(schema.user)
    .leftJoin(schema.userPreferences, eq(schema.userPreferences.userId, schema.user.id))
    .leftJoin(schema.householdMember, eq(schema.householdMember.userId, schema.user.id))
    .leftJoin(schema.household, eq(schema.household.id, schema.householdMember.householdId))
    .where(eq(schema.user.id, userId));
  if (!row) return null;
  const { personal, ...settings } = row;
  return { ...personal, ...settings };
}

/**
 * A user's preferences as they take effect: each one not set at its default, plus `today`, the calendar date it is
 * now in their time zone. Takes a transaction, for the Reminder schedulers.
 */
export async function effectivePreferences(db: Writer, userId: string): Promise<EffectivePreferencesToday> {
  const preferences = withDefaults(await savedPreferences(db, userId));
  return { ...preferences, today: calendarDateIn(preferences.timeZone) };
}

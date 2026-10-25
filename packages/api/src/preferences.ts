import { schema, type Database } from "@adulting/database";
import { preferencesUpdateSchema, type Preferences, type PreferencesUpdate } from "@adulting/validation";
import { eq } from "drizzle-orm";
import { scheduleDueDateReminders } from "./due-date-reminders";
import { scheduleMaintenanceReminders } from "./maintenance-reminders";

// Every preference the contract names, so a new one reads back without being listed here; one without a
// `user_preferences` column fails typecheck below.
const preferenceKeys = Object.keys(preferencesUpdateSchema.shape) as (keyof Preferences)[];

/** A user's preferences; null for any they haven't set. */
export async function getPreferences(db: Database, userId: string): Promise<Preferences> {
  const [row] = await db.select().from(schema.userPreferences).where(eq(schema.userPreferences.userId, userId));
  return Object.fromEntries(preferenceKeys.map((key) => [key, row?.[key] ?? null])) as Preferences;
}

/** The preferences that say when date-based Reminders, of Maintenance Items and Due Dates, are sent. */
const REMINDER_TIMING: (keyof Preferences)[] = ["timeZone", "dueSoonDays", "reminderSendTime"];

/**
 * Saves the preferences in `update`, leaving the rest as they were, and returns them all. A change to when
 * date-based Reminders are sent works out every Maintenance Item's and Due Date's again.
 */
export async function updatePreferences(db: Database, userId: string, update: PreferencesUpdate): Promise<Preferences> {
  if (Object.keys(update).length > 0) {
    await db.transaction(async (tx) => {
      await tx
        .insert(schema.userPreferences)
        .values({ userId, ...update })
        .onConflictDoUpdate({ target: schema.userPreferences.userId, set: update });
      if (REMINDER_TIMING.some((key) => key in update)) {
        await scheduleMaintenanceReminders(tx, userId, "all", { reading: false });
        await scheduleDueDateReminders(tx, userId, "all");
      }
    });
  }
  return getPreferences(db, userId);
}

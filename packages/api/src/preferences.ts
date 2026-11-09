import { schema, type Database } from "@adulting/database";
import { preferencesUpdateSchema, type Preferences, type PreferencesUpdate } from "@adulting/validation";
import { eq } from "drizzle-orm";
import { scheduleAppointmentReminders } from "./appointment-reminders";
import { scheduleDueDateReminders } from "./due-date-reminders";
import { savedPreferences } from "./effective-preferences";
import { householdOf } from "./households";
import { scheduleMaintenanceReminders } from "./maintenance-reminders";

// Every preference the contract names, so a new one reads back without being listed here.
const preferenceKeys = Object.keys(preferencesUpdateSchema.shape) as (keyof Preferences)[];

/** The preferences that are the Household's settings, shared by everyone in it; the rest are each person's own. */
const HOUSEHOLD_SETTINGS = ["baselinePromptDismissed", "dueSoonDays", "dueSoonMiles"] as const;
type HouseholdSetting = (typeof HOUSEHOLD_SETTINGS)[number];

/** Whether `update` touches the due-soon window, which only the Household's Owner can change. */
export function changesOwnerOnlySetting(update: PreferencesUpdate) {
  return "dueSoonDays" in update || "dueSoonMiles" in update;
}

/** A user's preferences, with the settings of their Household among them; null for any not set. */
export async function getPreferences(db: Database, userId: string): Promise<Preferences> {
  const saved = await savedPreferences(db, userId);
  return Object.fromEntries(preferenceKeys.map((key) => [key, saved?.[key] ?? null])) as Preferences;
}

/** The preferences that say when date-based Reminders, of Maintenance Items and Due Dates, are sent. */
const REMINDER_TIMING: (keyof Preferences)[] = ["timeZone", "dueSoonDays", "reminderSendTime"];

/** `update` divided into what's saved on the Household and what's saved for the user. */
function divide(update: PreferencesUpdate) {
  const isSetting = (key: string) => (HOUSEHOLD_SETTINGS as readonly string[]).includes(key);
  const entries = Object.entries(update);
  return {
    settings: Object.fromEntries(entries.filter(([key]) => isSetting(key))) as Pick<PreferencesUpdate, HouseholdSetting>,
    personal: Object.fromEntries(entries.filter(([key]) => !isSetting(key))) as Omit<PreferencesUpdate, HouseholdSetting>,
  };
}

/**
 * Saves the preferences in `update`, each where it belongs, leaving the rest as they were, and returns them all. A
 * change to when date-based Reminders are sent works out every Maintenance Item's and Due Date's again, and one to
 * the user's Appointment lead time every Appointment's they didn't set the Reminders of.
 */
export async function updatePreferences(db: Database, userId: string, update: PreferencesUpdate): Promise<Preferences> {
  const { settings, personal } = divide(update);
  if (Object.keys(update).length > 0) {
    await db.transaction(async (tx) => {
      const household = await householdOf(tx, userId);
      if (!household) throw new Error(`user ${userId} has no Household`);
      if (Object.keys(settings).length > 0) {
        await tx.update(schema.household).set(settings).where(eq(schema.household.id, household.id));
      }
      if (Object.keys(personal).length > 0) {
        await tx
          .insert(schema.userPreferences)
          .values({ userId, ...personal })
          .onConflictDoUpdate({ target: schema.userPreferences.userId, set: personal });
      }
      if (REMINDER_TIMING.some((key) => key in update)) {
        await scheduleMaintenanceReminders(tx, household.id, "all", { reading: false });
        await scheduleDueDateReminders(tx, household.id, "all");
      }
      if ("appointmentReminderMinutes" in update) await scheduleAppointmentReminders(tx, household.id, "all");
    });
  }
  return getPreferences(db, userId);
}

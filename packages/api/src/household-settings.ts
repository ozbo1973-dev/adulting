import { schema } from "@adulting/database";
import type { PreferencesUpdate } from "@adulting/validation";
import { getTableColumns } from "drizzle-orm";

/** The Household's columns that aren't settings: its id and its own dates. Every other column is one. */
const NOT_SETTINGS = ["id", "copiedAt", "createdAt", "updatedAt"] as const;

type HouseholdColumns = ReturnType<typeof getTableColumns<typeof schema.household>>;
export type HouseholdSetting = Exclude<keyof HouseholdColumns, (typeof NOT_SETTINGS)[number]>;

/** The columns of the Household's settings, by preference: shared by everyone in it, where the rest are each person's own. */
export const householdSettingColumns = Object.fromEntries(
  Object.entries(getTableColumns(schema.household)).filter(([key]) => !(NOT_SETTINGS as readonly string[]).includes(key)),
) as Pick<HouseholdColumns, HouseholdSetting>;

export const HOUSEHOLD_SETTINGS = Object.keys(householdSettingColumns) as HouseholdSetting[];

/** The settings anyone in the Household can change; only the Owner can change the rest. */
const ANYONE_CHANGES: readonly HouseholdSetting[] = ["baselinePromptDismissed"];

/** Whether `update` touches a setting only the Household's Owner can change, as the due-soon window is. */
export function changesOwnerOnlySetting(update: PreferencesUpdate) {
  return HOUSEHOLD_SETTINGS.some((key) => key in update && !ANYONE_CHANGES.includes(key));
}

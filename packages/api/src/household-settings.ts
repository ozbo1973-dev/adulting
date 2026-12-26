import { schema } from "@adulting/database";
import type { PreferencesUpdate } from "@adulting/validation";
import { getTableColumns } from "drizzle-orm";

/** Every other column of the Household is a setting. */
const NOT_SETTINGS = ["id", "copiedAt", "createdAt", "updatedAt"] as const;

type HouseholdColumns = ReturnType<typeof getTableColumns<typeof schema.household>>;
export type HouseholdSetting = Exclude<keyof HouseholdColumns, (typeof NOT_SETTINGS)[number]>;

/** Shared by everyone in the Household, where the rest of the preferences are each person's own. */
export const householdSettingColumns = Object.fromEntries(
  Object.entries(getTableColumns(schema.household)).filter(
    ([key]) => !(NOT_SETTINGS as readonly string[]).includes(key),
  ),
) as Pick<HouseholdColumns, HouseholdSetting>;

export const HOUSEHOLD_SETTINGS = Object.keys(householdSettingColumns) as HouseholdSetting[];

/** The settings anyone in the Household can change; only the Owner can change the rest. */
const ANYONE_CHANGES: readonly HouseholdSetting[] = ["baselinePromptDismissed"];

export function changesOwnerOnlySetting(update: PreferencesUpdate) {
  return HOUSEHOLD_SETTINGS.some((key) => key in update && !ANYONE_CHANGES.includes(key));
}

import { schema, type Database } from "@adulting/database";
import {
  DEFAULT_DUE_SOON_WINDOW,
  calendarDateIn,
  dueStatus,
  nextDue,
  type DueStatus,
  type MaintenanceSchedule,
} from "@adulting/shared";
import { eq } from "drizzle-orm";
import { latestMileages } from "./mileages";

/** A Maintenance Item as its status needs it: its schedule, its Vehicle, and whether that's archived. */
export type StatusItem = MaintenanceSchedule & { vehicleId: string; archived: boolean };

/**
 * How to tell where any of the user's Maintenance Items on `vehicleIds` stands today, in their time zone and Due
 * Soon window, with its Vehicle's latest mileage: null for one on an archived Vehicle, which has nothing due.
 */
export async function maintenanceStatusOf(
  db: Database,
  userId: string,
  vehicleIds: string[],
): Promise<(item: StatusItem) => DueStatus | null> {
  const [mileages, [preferences]] = await Promise.all([
    latestMileages(db, [...new Set(vehicleIds)]),
    db
      .select({
        timeZone: schema.userPreferences.timeZone,
        dueSoonDays: schema.userPreferences.dueSoonDays,
        dueSoonMiles: schema.userPreferences.dueSoonMiles,
      })
      .from(schema.userPreferences)
      .where(eq(schema.userPreferences.userId, userId)),
  ]);
  const today = calendarDateIn(preferences?.timeZone ?? "UTC");
  const window = {
    days: preferences?.dueSoonDays ?? DEFAULT_DUE_SOON_WINDOW.days,
    miles: preferences?.dueSoonMiles ?? DEFAULT_DUE_SOON_WINDOW.miles,
  };
  return (item) =>
    item.archived ? null : dueStatus(nextDue(item), { today, mileage: mileages.get(item.vehicleId) ?? null, window });
}

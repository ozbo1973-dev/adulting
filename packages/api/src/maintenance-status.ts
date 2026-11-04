import type { Database } from "@adulting/database";
import { dueStatus, nextDue, type DueStatus, type MaintenanceSchedule } from "@adulting/shared";
import { effectivePreferences } from "./effective-preferences";
import { latestMileages } from "./mileages";

/** A Maintenance Item as its status needs it: its schedule, its Vehicle, and whether that's archived. */
type StatusItem = MaintenanceSchedule & { vehicleId: string; archived: boolean };

/**
 * How to tell where any of the user's Maintenance Items on `vehicleIds` stands today, in their time zone and Due
 * Soon window, with its Vehicle's latest mileage: null for one on an archived Vehicle, which has nothing due.
 */
export async function maintenanceStatusOf(
  db: Database,
  userId: string,
  vehicleIds: string[],
): Promise<(item: StatusItem) => DueStatus | null> {
  const [mileages, { today, dueSoonDays, dueSoonMiles }] = await Promise.all([
    latestMileages(db, [...new Set(vehicleIds)]),
    effectivePreferences(db, userId),
  ]);
  const window = { days: dueSoonDays, miles: dueSoonMiles };
  return (item) =>
    item.archived ? null : dueStatus(nextDue(item), { today, mileage: mileages.get(item.vehicleId) ?? null, window });
}

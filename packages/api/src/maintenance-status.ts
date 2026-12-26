import type { Database } from "@adulting/database";
import { dueStatus, nextDue, type DueStatus, type MaintenanceSchedule } from "@adulting/shared";
import { effectivePreferences } from "./effective-preferences";
import { latestMileages } from "./mileages";

type StatusItem = MaintenanceSchedule & { vehicleId: string; archived: boolean };

/** An item on an archived Vehicle has nothing due, so its status is null. */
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

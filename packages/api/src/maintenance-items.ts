import { schema, type Database } from "@adulting/database";
import {
  DEFAULT_DUE_SOON_WINDOW,
  calendarDateIn,
  dueStatus,
  nextDue,
  type DueStatus,
  type MaintenanceSchedule,
  type NextDue,
} from "@adulting/shared";
import {
  maintenanceScheduleIssue,
  scheduleOf,
  type MaintenanceItemCreate,
  type MaintenanceItemFilter,
  type MaintenanceItemUpdate,
} from "@adulting/validation";
import { and, asc, eq, sql, type SQL } from "drizzle-orm";
import { scheduleMaintenanceReminders } from "./maintenance-reminders";
import { getPreferences } from "./preferences";
import { latestMileages } from "./mileages";
import type { VehicleFailure } from "./vehicles";

/**
 * A Maintenance Item as stored, with when it's next due (null once a one-time item is done) and where it
 * stands today; the status is null on an archived Vehicle, which has nothing due.
 */
export type MaintenanceItem = MaintenanceSchedule & {
  id: string;
  vehicleId: string;
  name: string;
  nextDue: NextDue | null;
  status: DueStatus | null;
};

/** A Maintenance Item's own columns, its schedule among them. */
export const itemColumns = {
  id: schema.maintenanceItem.id,
  vehicleId: schema.maintenanceItem.vehicleId,
  name: schema.maintenanceItem.name,
  repeat: schema.maintenanceItem.repeat,
  intervalMonths: schema.maintenanceItem.intervalMonths,
  intervalMiles: schema.maintenanceItem.intervalMiles,
  lastDoneDate: schema.maintenanceItem.lastDoneDate,
  lastDoneMileage: schema.maintenanceItem.lastDoneMileage,
  dueDate: schema.maintenanceItem.dueDate,
  dueMileage: schema.maintenanceItem.dueMileage,
};

function ownItem(userId: string, id: string) {
  return and(eq(schema.maintenanceItem.id, id), eq(schema.maintenanceItem.userId, userId));
}

/** The user's items matching `where`, oldest first, each with its next due point and status. */
async function itemsWhere(db: Database, userId: string, where?: SQL): Promise<MaintenanceItem[]> {
  const rows = await db
    .select({
      ...itemColumns,
      archived: sql<boolean>`${schema.vehicle.archivedAt} is not null`.mapWith(Boolean),
    })
    .from(schema.maintenanceItem)
    .innerJoin(schema.vehicle, eq(schema.vehicle.id, schema.maintenanceItem.vehicleId))
    .where(and(eq(schema.maintenanceItem.userId, userId), where))
    .orderBy(asc(schema.maintenanceItem.seq));
  if (rows.length === 0) return [];
  const [mileages, preferences] = await Promise.all([
    latestMileages(db, [...new Set(rows.map((row) => row.vehicleId))]),
    getPreferences(db, userId),
  ]);
  const today = calendarDateIn(preferences.timeZone ?? "UTC");
  const window = {
    days: preferences.dueSoonDays ?? DEFAULT_DUE_SOON_WINDOW.days,
    miles: preferences.dueSoonMiles ?? DEFAULT_DUE_SOON_WINDOW.miles,
  };
  return rows.map(({ archived, ...item }) => {
    const next = nextDue(item);
    const mileage = mileages.get(item.vehicleId) ?? null;
    return {
      ...item,
      nextDue: next ?? null,
      status: archived ? null : dueStatus(next, { today, mileage, window }),
    };
  });
}

/** The user's Maintenance Items, or one of their Vehicles' (none for another user's), in the order added. */
export function listMaintenanceItems(
  db: Database,
  userId: string,
  { vehicleId }: MaintenanceItemFilter,
): Promise<MaintenanceItem[]> {
  return itemsWhere(db, userId, vehicleId === undefined ? undefined : eq(schema.maintenanceItem.vehicleId, vehicleId));
}

async function findItem(db: Database, userId: string, id: string) {
  const [item] = await itemsWhere(db, userId, eq(schema.maintenanceItem.id, id));
  return item;
}

/** Adds a Maintenance Item to one of the user's Vehicles. */
export async function createMaintenanceItem(
  db: Database,
  userId: string,
  { vehicleId, name, ...schedule }: MaintenanceItemCreate,
): Promise<MaintenanceItem | VehicleFailure> {
  const [vehicle] = await db
    .select({ id: schema.vehicle.id })
    .from(schema.vehicle)
    .where(and(eq(schema.vehicle.id, vehicleId), eq(schema.vehicle.userId, userId)));
  if (!vehicle) return { error: "vehicle_not_found" };
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(schema.maintenanceItem)
      .values({ userId, vehicleId, name, ...scheduleOf(schedule) })
      .returning({ id: schema.maintenanceItem.id });
    await scheduleMaintenanceReminders(tx, userId, { itemIds: [row!.id] }, { reading: false });
    return row!.id;
  });
  return (await findItem(db, userId, id))!;
}

/**
 * Saves the changes in `update` to one of the user's items. Setting the due date or mileage directly overrides
 * the calculation; null clears it. The item as changed must still fit its repeat mode, and changing the mode
 * forgets when it was last done.
 */
export async function updateMaintenanceItem(
  db: Database,
  userId: string,
  id: string,
  update: MaintenanceItemUpdate,
): Promise<MaintenanceItem | VehicleFailure> {
  const [current] = await db.select(itemColumns).from(schema.maintenanceItem).where(ownItem(userId, id));
  if (!current) return { error: "not_found" };
  // A completion under one repeat mode means something else under another (a one-time item with one is done),
  // so changing the mode forgets it unless the update gives one.
  const changes =
    update.repeat !== undefined && update.repeat !== current.repeat
      ? { lastDoneDate: null, lastDoneMileage: null, ...update }
      : update;
  const issue = maintenanceScheduleIssue(scheduleOf({ ...current, ...changes }));
  if (issue !== undefined) return { error: "invalid_schedule", message: issue };
  if (Object.keys(changes).length > 0) {
    await db.transaction(async (tx) => {
      await tx.update(schema.maintenanceItem).set(changes).where(ownItem(userId, id));
      await scheduleMaintenanceReminders(tx, userId, { itemIds: [id] }, { reading: false });
    });
  }
  return (await findItem(db, userId, id)) ?? { error: "not_found" };
}

/** Deletes one of the user's items, and its Reminders' sends with it. */
export async function deleteMaintenanceItem(
  db: Database,
  userId: string,
  id: string,
): Promise<{ deleted: true } | VehicleFailure> {
  const deleted = await db
    .delete(schema.maintenanceItem)
    .where(ownItem(userId, id))
    .returning({ id: schema.maintenanceItem.id });
  return deleted.length > 0 ? { deleted: true } : { error: "not_found" };
}

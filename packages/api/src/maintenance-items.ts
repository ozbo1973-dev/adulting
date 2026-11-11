import { schema, type Database } from "@adulting/database";
import { nextDue, type DueStatus, type MaintenanceSchedule, type NextDue } from "@adulting/shared";
import {
  maintenanceScheduleIssue,
  scheduleOf,
  type MaintenanceItemCreate,
  type MaintenanceItemFilter,
  type MaintenanceItemUpdate,
} from "@adulting/validation";
import { and, asc, eq, sql, type SQL } from "drizzle-orm";
import type { Caller } from "./households";
import { scheduleMaintenanceReminders } from "./maintenance-reminders";
import { maintenanceStatusOf } from "./maintenance-status";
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

function ownItem(householdId: string, id: string) {
  return and(eq(schema.maintenanceItem.id, id), eq(schema.maintenanceItem.householdId, householdId));
}

/** The Household's items matching `where`, oldest first, each with its next due point and status today for `caller`. */
async function itemsWhere(db: Database, caller: Caller, where?: SQL): Promise<MaintenanceItem[]> {
  const rows = await db
    .select({
      ...itemColumns,
      archived: sql<boolean>`${schema.vehicle.archivedAt} is not null`.mapWith(Boolean),
    })
    .from(schema.maintenanceItem)
    .innerJoin(schema.vehicle, eq(schema.vehicle.id, schema.maintenanceItem.vehicleId))
    .where(and(eq(schema.maintenanceItem.householdId, caller.householdId), where))
    .orderBy(asc(schema.maintenanceItem.seq));
  if (rows.length === 0) return [];
  const statusOf = await maintenanceStatusOf(
    db,
    caller.userId,
    rows.map((row) => row.vehicleId),
  );
  return rows.map(({ archived, ...item }) => ({
    ...item,
    nextDue: nextDue(item) ?? null,
    status: statusOf({ ...item, archived }),
  }));
}

/** The Household's Maintenance Items, or one of its Vehicles' (none for another Household's), in the order added. */
export function listMaintenanceItems(
  db: Database,
  caller: Caller,
  { vehicleId }: MaintenanceItemFilter,
): Promise<MaintenanceItem[]> {
  return itemsWhere(db, caller, vehicleId === undefined ? undefined : eq(schema.maintenanceItem.vehicleId, vehicleId));
}

async function findItem(db: Database, caller: Caller, id: string) {
  const [item] = await itemsWhere(db, caller, eq(schema.maintenanceItem.id, id));
  return item;
}

/** Adds a Maintenance Item to one of the Household's Vehicles. */
export async function createMaintenanceItem(
  db: Database,
  caller: Caller,
  { vehicleId, name, ...schedule }: MaintenanceItemCreate,
): Promise<MaintenanceItem | VehicleFailure> {
  const [vehicle] = await db
    .select({ id: schema.vehicle.id })
    .from(schema.vehicle)
    .where(and(eq(schema.vehicle.id, vehicleId), eq(schema.vehicle.householdId, caller.householdId)));
  if (!vehicle) return { error: "vehicle_not_found" };
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(schema.maintenanceItem)
      .values({ householdId: caller.householdId, vehicleId, name, ...scheduleOf(schedule), createdAt: new Date() })
      .returning({ id: schema.maintenanceItem.id });
    await scheduleMaintenanceReminders(tx, caller.householdId, { itemIds: [row!.id] }, { reading: false });
    return row!.id;
  });
  return (await findItem(db, caller, id))!;
}

/**
 * Saves the changes in `update` to one of the Household's items. Setting the due date or mileage directly overrides
 * the calculation; null clears it. The item as changed must still fit its repeat mode, and changing the mode
 * forgets when it was last done.
 */
export async function updateMaintenanceItem(
  db: Database,
  caller: Caller,
  id: string,
  update: MaintenanceItemUpdate,
): Promise<MaintenanceItem | VehicleFailure> {
  const [current] = await db.select(itemColumns).from(schema.maintenanceItem).where(ownItem(caller.householdId, id));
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
      await tx.update(schema.maintenanceItem).set(changes).where(ownItem(caller.householdId, id));
      await scheduleMaintenanceReminders(tx, caller.householdId, { itemIds: [id] }, { reading: false });
    });
  }
  return (await findItem(db, caller, id)) ?? { error: "not_found" };
}

/** Deletes one of the Household's items, and its Reminders' sends with it. */
export async function deleteMaintenanceItem(
  db: Database,
  { householdId }: Caller,
  id: string,
): Promise<{ deleted: true } | VehicleFailure> {
  const deleted = await db
    .delete(schema.maintenanceItem)
    .where(ownItem(householdId, id))
    .returning({ id: schema.maintenanceItem.id });
  return deleted.length > 0 ? { deleted: true } : { error: "not_found" };
}

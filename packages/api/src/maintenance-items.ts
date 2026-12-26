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
import { householdRowsById } from "./household-rows-by-id";
import type { Caller } from "./households";
import { scheduleMaintenanceReminders } from "./maintenance-reminders";
import { maintenanceStatusOf } from "./maintenance-status";
import type { VehicleFailure } from "./vehicles";

/** `nextDue` is null once a one-time item is done; `status` is null on an archived Vehicle, which has nothing due. */
export type MaintenanceItem = MaintenanceSchedule & {
  id: string;
  vehicleId: string;
  name: string;
  nextDue: NextDue | null;
  status: DueStatus | null;
};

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

/** In the order added; another Household's Vehicle has none. */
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

export async function createMaintenanceItem(
  db: Database,
  caller: Caller,
  { vehicleId, name, ...schedule }: MaintenanceItemCreate,
): Promise<MaintenanceItem | VehicleFailure> {
  const vehicles = await householdRowsById(db, caller.householdId, schema.vehicle, [vehicleId]);
  if (!vehicles.has(vehicleId)) return { error: "vehicle_not_found" };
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

/** Setting the due date or mileage directly overrides the calculation; null clears it. */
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

/** Its Reminders' sends go with it. */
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

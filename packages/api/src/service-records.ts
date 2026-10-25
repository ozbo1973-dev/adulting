import { schema, type Database } from "@adulting/database";
import { completeMaintenance, type DatedMileage, type MaintenanceSchedule } from "@adulting/shared";
import type { ServiceRecordCreate, ServiceRecordFilter, ServiceRecordUpdate } from "@adulting/validation";
import { and, asc, desc, eq, inArray, notInArray, type SQL } from "drizzle-orm";
import { itemColumns } from "./maintenance-items";
import { scheduleMaintenanceReminders } from "./maintenance-reminders";
import { isAfterToday, type VehicleFailure } from "./vehicles";

/** Maintenance done on a Vehicle as of a date ("YYYY-MM-DD"), with the Maintenance Items it completed. */
export type ServiceRecord = {
  id: string;
  vehicleId: string;
  date: string;
  mileage: number;
  costCents: number | null;
  shop: string | null;
  notes: string | null;
  /** In the order the items were added to the Vehicle. */
  maintenanceItems: { id: string; name: string }[];
};

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

const recordColumns = {
  id: schema.serviceRecord.id,
  vehicleId: schema.serviceRecord.vehicleId,
  date: schema.serviceRecord.date,
  mileage: schema.serviceRecord.mileage,
  costCents: schema.serviceRecord.costCents,
  shop: schema.serviceRecord.shop,
  notes: schema.serviceRecord.notes,
};

function ownRecord(userId: string, id: string) {
  return and(eq(schema.serviceRecord.id, id), eq(schema.serviceRecord.userId, userId));
}

/** The user's records matching `where`, newest first, each with the items it completed. */
async function recordsWhere(db: Database, userId: string, where?: SQL): Promise<ServiceRecord[]> {
  const rows = await db
    .select(recordColumns)
    .from(schema.serviceRecord)
    .where(and(eq(schema.serviceRecord.userId, userId), where))
    .orderBy(desc(schema.serviceRecord.date), desc(schema.serviceRecord.seq));
  if (rows.length === 0) return [];
  const links = await db
    .select({
      serviceRecordId: schema.serviceRecordItem.serviceRecordId,
      id: schema.maintenanceItem.id,
      name: schema.maintenanceItem.name,
    })
    .from(schema.serviceRecordItem)
    .innerJoin(schema.maintenanceItem, eq(schema.maintenanceItem.id, schema.serviceRecordItem.maintenanceItemId))
    .where(
      inArray(
        schema.serviceRecordItem.serviceRecordId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(asc(schema.maintenanceItem.seq));
  return rows.map((row) => ({
    ...row,
    maintenanceItems: links.filter((link) => link.serviceRecordId === row.id).map(({ id, name }) => ({ id, name })),
  }));
}

/** The user's Service Records, or one of their Vehicles' (none for another user's), newest first. */
export function listServiceRecords(
  db: Database,
  userId: string,
  { vehicleId }: ServiceRecordFilter,
): Promise<ServiceRecord[]> {
  return recordsWhere(db, userId, vehicleId === undefined ? undefined : eq(schema.serviceRecord.vehicleId, vehicleId));
}

async function findRecord(db: Database, userId: string, id: string) {
  const [record] = await recordsWhere(db, userId, eq(schema.serviceRecord.id, id));
  return record;
}

/** A Maintenance Item with its schedule, as completing it needs. */
type ScheduledItem = MaintenanceSchedule & { id: string };

/** The user's items `ids` on `vehicleId`, with their schedules; undefined unless every one of them is. */
async function itemsOnVehicle(
  db: Database,
  userId: string,
  vehicleId: string,
  ids: string[],
): Promise<ScheduledItem[] | undefined> {
  if (ids.length === 0) return [];
  const items = await db
    .select(itemColumns)
    .from(schema.maintenanceItem)
    .where(
      and(
        inArray(schema.maintenanceItem.id, ids),
        eq(schema.maintenanceItem.vehicleId, vehicleId),
        eq(schema.maintenanceItem.userId, userId),
      ),
    );
  return items.length === ids.length ? items : undefined;
}

/** Links `items` to the record `serviceRecordId` and completes each as of `done`, the record's date and mileage. */
async function linkAndComplete(
  tx: Transaction,
  userId: string,
  serviceRecordId: string,
  items: ScheduledItem[],
  done: DatedMileage,
) {
  if (items.length === 0) return;
  await tx
    .insert(schema.serviceRecordItem)
    .values(items.map((item) => ({ userId, serviceRecordId, maintenanceItemId: item.id })));
  for (const item of items) {
    const changes = completeMaintenance(item, done);
    if (changes !== undefined) {
      await tx.update(schema.maintenanceItem).set(changes).where(eq(schema.maintenanceItem.id, item.id));
    }
  }
}

/**
 * Logs a Service Record for one of the user's Vehicles, dated today or earlier, completing the Vehicle's items
 * in `maintenanceItemIds` as `completeMaintenance` says. Its mileage counts as a new reading for Reminders.
 */
export async function createServiceRecord(
  db: Database,
  userId: string,
  { maintenanceItemIds, ...input }: ServiceRecordCreate,
): Promise<ServiceRecord | VehicleFailure> {
  const [vehicle] = await db
    .select({ id: schema.vehicle.id })
    .from(schema.vehicle)
    .where(and(eq(schema.vehicle.id, input.vehicleId), eq(schema.vehicle.userId, userId)));
  if (!vehicle) return { error: "vehicle_not_found" };
  if (await isAfterToday(db, userId, input.date)) return { error: "service_in_future" };
  const items = await itemsOnVehicle(db, userId, input.vehicleId, maintenanceItemIds);
  if (items === undefined) return { error: "item_not_on_vehicle" };
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(schema.serviceRecord)
      .values({ userId, ...input })
      .returning({ id: schema.serviceRecord.id });
    await linkAndComplete(tx, userId, row!.id, items, input);
    // Its mileage is a new reading, so the Vehicle's items can become due by it.
    await scheduleMaintenanceReminders(tx, userId, { vehicleId: input.vehicleId }, { reading: true });
    return row!.id;
  });
  return (await findRecord(db, userId, id))!;
}

/**
 * Saves the changes in `update` to one of the user's records; it stays dated today or earlier. Items newly in
 * `maintenanceItemIds` are completed, and items taken out of it are left as they are. A new date or mileage
 * carries over to the items it still completes whose last completion is still this record's (the same date and
 * mileage).
 */
export async function updateServiceRecord(
  db: Database,
  userId: string,
  id: string,
  { maintenanceItemIds, ...changes }: ServiceRecordUpdate,
): Promise<ServiceRecord | VehicleFailure> {
  const [current] = await db.select(recordColumns).from(schema.serviceRecord).where(ownRecord(userId, id));
  if (!current) return { error: "not_found" };
  if (changes.date !== undefined && (await isAfterToday(db, userId, changes.date))) {
    return { error: "service_in_future" };
  }
  const linked = (
    await db
      .select({ id: schema.serviceRecordItem.maintenanceItemId })
      .from(schema.serviceRecordItem)
      .where(eq(schema.serviceRecordItem.serviceRecordId, id))
  ).map((link) => link.id);
  const requested = maintenanceItemIds ?? linked;
  const added = await itemsOnVehicle(
    db,
    userId,
    current.vehicleId,
    requested.filter((itemId) => !linked.includes(itemId)),
  );
  if (added === undefined) return { error: "item_not_on_vehicle" };
  const stillLinked = requested.filter((itemId) => linked.includes(itemId));
  const done = { date: changes.date ?? current.date, mileage: changes.mileage ?? current.mileage };

  await db.transaction(async (tx) => {
    if (Object.keys(changes).length > 0) await tx.update(schema.serviceRecord).set(changes).where(ownRecord(userId, id));
    if (maintenanceItemIds !== undefined) {
      await tx
        .delete(schema.serviceRecordItem)
        .where(
          and(
            eq(schema.serviceRecordItem.serviceRecordId, id),
            requested.length === 0 ? undefined : notInArray(schema.serviceRecordItem.maintenanceItemId, requested),
          ),
        );
    }
    if (stillLinked.length > 0 && (done.date !== current.date || done.mileage !== current.mileage)) {
      // An item last done since, or set by hand, no longer has this record as its last completion.
      await tx
        .update(schema.maintenanceItem)
        .set({ lastDoneDate: done.date, lastDoneMileage: done.mileage })
        .where(
          and(
            inArray(schema.maintenanceItem.id, stillLinked),
            eq(schema.maintenanceItem.lastDoneDate, current.date),
            eq(schema.maintenanceItem.lastDoneMileage, current.mileage),
          ),
        );
    }
    await linkAndComplete(tx, userId, id, added, done);
    // Its mileage, corrected or not, is a reading.
    await scheduleMaintenanceReminders(tx, userId, { vehicleId: current.vehicleId }, { reading: true });
  });
  return (await findRecord(db, userId, id)) ?? { error: "not_found" };
}

/**
 * Deletes one of the user's records; the items it completed are left as they are, and its Vehicle's items go by the
 * mileage left, as when a reading is deleted.
 */
export async function deleteServiceRecord(
  db: Database,
  userId: string,
  id: string,
): Promise<{ deleted: true } | VehicleFailure> {
  return db.transaction(async (tx) => {
    const [deleted] = await tx
      .delete(schema.serviceRecord)
      .where(ownRecord(userId, id))
      .returning({ vehicleId: schema.serviceRecord.vehicleId });
    if (!deleted) return { error: "not_found" };
    await scheduleMaintenanceReminders(tx, userId, { vehicleId: deleted.vehicleId }, { reading: true });
    return { deleted: true };
  });
}

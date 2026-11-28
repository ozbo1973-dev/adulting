import { schema, type Database } from "@adulting/database";
import { latestMileage, type DatedMileage } from "@adulting/shared";
import {
  scheduleOf,
  type MileageReadingCreate,
  type MileageReadingUpdate,
  type VehicleCreate,
  type VehicleFilter,
  type VehicleUpdate,
} from "@adulting/validation";
import { and, asc, desc, eq, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import { effectivePreferences } from "./effective-preferences";
import { householdRowsById } from "./household-rows-by-id";
import type { Caller } from "./households";
import { unlessTaken } from "./failure";
import { isId } from "./id-param";
import { scheduleMaintenanceReminders } from "./maintenance-reminders";
import { mileagesFor } from "./mileages";

/** A Vehicle with what's known of its details (null when not given) and its latest mileage, if any. */
export type Vehicle = {
  id: string;
  name: string;
  year: number | null;
  make: string | null;
  model: string | null;
  vin: string | null;
  licensePlate: string | null;
  /** "YYYY-MM-DD". */
  purchaseDate: string | null;
  purchasePriceCents: number | null;
  archived: boolean;
  latestMileage: DatedMileage | null;
};

/** An odometer reading for a Vehicle as of a date ("YYYY-MM-DD"). */
export type MileageReading = { id: string; vehicleId: string; date: string; mileage: number };

/** A Vehicle with its Mileage Readings, newest first. */
export type VehicleWithReadings = Vehicle & { readings: MileageReading[] };

/**
 * Why a change to a Vehicle, its readings, Maintenance Items or Service Records didn't happen. Another Household's are
 * "not found", as if they didn't exist.
 */
export type VehicleFailure =
  | { error: "not_found" }
  | { error: "vehicle_not_found" }
  | { error: "reading_date_taken" }
  | { error: "reading_in_future" }
  | { error: "service_in_future" }
  | { error: "item_not_on_vehicle" }
  | { error: "invalid_schedule"; message: string };

const vehicleColumns = {
  id: schema.vehicle.id,
  name: schema.vehicle.name,
  year: schema.vehicle.year,
  make: schema.vehicle.make,
  model: schema.vehicle.model,
  vin: schema.vehicle.vin,
  licensePlate: schema.vehicle.licensePlate,
  purchaseDate: schema.vehicle.purchaseDate,
  purchasePriceCents: schema.vehicle.purchasePriceCents,
  archived: sql<boolean>`${schema.vehicle.archivedAt} is not null`.mapWith(Boolean),
};

const readingColumns = {
  id: schema.mileageReading.id,
  vehicleId: schema.mileageReading.vehicleId,
  date: schema.mileageReading.date,
  mileage: schema.mileageReading.mileage,
};

function ownVehicle(householdId: string, id: string) {
  return and(eq(schema.vehicle.id, id), eq(schema.vehicle.householdId, householdId));
}

function ownReading(householdId: string, id: string) {
  return and(eq(schema.mileageReading.id, id), eq(schema.mileageReading.householdId, householdId));
}

/** The unique key that keeps a Vehicle to one reading per date. */
const ONE_PER_DATE = "mileage_reading_vehicle_id_date_unique";

/** Runs a write that may hit ONE_PER_DATE, which reports as `reading_date_taken`. */
function onePerDate<T>(write: () => Promise<T>): Promise<T | VehicleFailure> {
  return unlessTaken(ONE_PER_DATE, { error: "reading_date_taken" }, write);
}

/**
 * Whether `date` is after today in the user's time zone (UTC until they save one): an odometer can't be read, nor
 * a service done, ahead.
 */
export async function isAfterToday(db: Database, userId: string, date: string) {
  const { today } = await effectivePreferences(db, userId);
  // ISO calendar dates sort as strings.
  return date > today;
}

/** The Household's Vehicles matching `where`, oldest first, each with its latest mileage. */
async function vehiclesWhere(db: Database, householdId: string, where?: SQL): Promise<Vehicle[]> {
  const rows = await db
    .select(vehicleColumns)
    .from(schema.vehicle)
    .where(and(eq(schema.vehicle.householdId, householdId), where))
    .orderBy(asc(schema.vehicle.seq));
  const mileages = await mileagesFor(
    db,
    rows.map((row) => row.id),
  );
  return rows.map((row) => {
    const latest = latestMileage(mileages.get(row.id) ?? []);
    return { ...row, latestMileage: latest ? { date: latest.date, mileage: latest.mileage } : null };
  });
}

/** The Household's active Vehicles, or with `archived`, its archived ones; oldest first. */
export function listVehicles(db: Database, { householdId }: Caller, { archived }: VehicleFilter): Promise<Vehicle[]> {
  return vehiclesWhere(db, householdId, archived ? isNotNull(schema.vehicle.archivedAt) : isNull(schema.vehicle.archivedAt));
}

/** One of the Household's Vehicles, or undefined if it has no such Vehicle. */
async function findVehicle(db: Database, householdId: string, id: string) {
  const [vehicle] = await vehiclesWhere(db, householdId, eq(schema.vehicle.id, id));
  return vehicle;
}

/** One of the Household's Vehicles, archived or not, with its readings; undefined if it has no such Vehicle. */
export async function getVehicle(db: Database, { householdId }: Caller, id: string): Promise<VehicleWithReadings | undefined> {
  if (!isId(id)) return undefined;
  const vehicle = await findVehicle(db, householdId, id);
  if (!vehicle) return undefined;
  const readings = await db
    .select(readingColumns)
    .from(schema.mileageReading)
    .where(eq(schema.mileageReading.vehicleId, id))
    // One reading per Vehicle per date, so the date alone orders them.
    .orderBy(desc(schema.mileageReading.date));
  return { ...vehicle, readings };
}

/** Adds a Vehicle with its starting Maintenance Items, in the order given; all of it or none. */
export async function createVehicle(
  db: Database,
  { householdId }: Caller,
  { maintenanceItems = [], ...details }: VehicleCreate,
): Promise<Vehicle> {
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(schema.vehicle)
      .values({ householdId, ...details })
      .returning({ id: schema.vehicle.id });
    if (maintenanceItems.length > 0) {
      // Postgres numbers each row's `seq` in the order of the values, which keeps them in the order given.
      await tx
        .insert(schema.maintenanceItem)
        .values(maintenanceItems.map(({ name, ...schedule }) => ({ householdId, vehicleId: row!.id, name, ...scheduleOf(schedule), createdAt: new Date() })));
      await scheduleMaintenanceReminders(tx, householdId, { vehicleId: row!.id }, { reading: false });
    }
    return row!.id;
  });
  return (await findVehicle(db, householdId, id))!;
}

/**
 * Saves the changes in `update` to one of the Household's Vehicles; `archived` archives or unarchives it. Archiving drops
 * its items' pending Reminders, and unarchiving works them out again.
 */
export async function updateVehicle(
  db: Database,
  { householdId }: Caller,
  id: string,
  { archived, ...details }: VehicleUpdate,
): Promise<Vehicle | VehicleFailure> {
  const [current] = await db
    .select({ archivedAt: schema.vehicle.archivedAt })
    .from(schema.vehicle)
    .where(ownVehicle(householdId, id));
  if (!current) return { error: "not_found" };
  // Archiving an archived Vehicle keeps when it was first archived.
  const archivedAt = archived === undefined ? undefined : archived ? (current.archivedAt ?? new Date()) : null;
  const changes = { ...details, ...(archivedAt === undefined ? {} : { archivedAt }) };
  if (Object.keys(changes).length > 0) {
    await db.transaction(async (tx) => {
      await tx.update(schema.vehicle).set(changes).where(ownVehicle(householdId, id));
      if (archived !== undefined) await scheduleMaintenanceReminders(tx, householdId, { vehicleId: id }, { reading: false });
    });
  }
  return (await findVehicle(db, householdId, id)) ?? { error: "not_found" };
}

/**
 * Records a reading for one of the Household's Vehicles, dated today or earlier; a Vehicle has at most one per date. A new
 * reading is when its items can become Due Soon or Overdue by mileage, and send their Reminders.
 */
export async function createMileageReading(
  db: Database,
  { householdId, userId }: Caller,
  input: MileageReadingCreate,
): Promise<MileageReading | VehicleFailure> {
  const vehicles = await householdRowsById(db, householdId, schema.vehicle, [input.vehicleId]);
  if (!vehicles.has(input.vehicleId)) return { error: "vehicle_not_found" };
  if (await isAfterToday(db, userId, input.date)) return { error: "reading_in_future" };
  return onePerDate(() =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .insert(schema.mileageReading)
        .values({ householdId, ...input })
        .returning(readingColumns);
      await scheduleMaintenanceReminders(tx, householdId, { vehicleId: input.vehicleId }, { reading: true });
      return row!;
    }),
  );
}

/**
 * Saves the changes in `update` to one of the Household's readings; it stays dated today or earlier. A corrected reading
 * counts as entered, so its Vehicle's items go by the mileage as it now stands.
 */
export async function updateMileageReading(
  db: Database,
  { householdId, userId }: Caller,
  id: string,
  update: MileageReadingUpdate,
): Promise<MileageReading | VehicleFailure> {
  if (Object.keys(update).length === 0) {
    const [current] = await db.select(readingColumns).from(schema.mileageReading).where(ownReading(householdId, id));
    return current ?? { error: "not_found" };
  }
  if (update.date !== undefined && (await isAfterToday(db, userId, update.date))) return { error: "reading_in_future" };
  return onePerDate(() =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.mileageReading)
        .set(update)
        .where(ownReading(householdId, id))
        .returning(readingColumns);
      if (!row) return { error: "not_found" } as const;
      await scheduleMaintenanceReminders(tx, householdId, { vehicleId: row.vehicleId }, { reading: true });
      return row;
    }),
  );
}

/** Deletes one of the Household's readings; its Vehicle's items go by the mileage left, as a corrected reading does. */
export async function deleteMileageReading(
  db: Database,
  { householdId }: Caller,
  id: string,
): Promise<{ deleted: true } | VehicleFailure> {
  return db.transaction(async (tx) => {
    const [deleted] = await tx
      .delete(schema.mileageReading)
      .where(ownReading(householdId, id))
      .returning({ vehicleId: schema.mileageReading.vehicleId });
    if (!deleted) return { error: "not_found" };
    await scheduleMaintenanceReminders(tx, householdId, { vehicleId: deleted.vehicleId }, { reading: true });
    return { deleted: true };
  });
}

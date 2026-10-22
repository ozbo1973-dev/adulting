import { schema, type Database } from "@adulting/database";
import { calendarDateIn, latestMileage, type DatedMileage } from "@adulting/shared";
import {
  scheduleOf,
  type MileageReadingCreate,
  type MileageReadingUpdate,
  type VehicleCreate,
  type VehicleFilter,
  type VehicleUpdate,
} from "@adulting/validation";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import { unlessTaken } from "./failure";
import { isId } from "./id-param";
import { getPreferences } from "./preferences";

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
 * Why a change to a Vehicle, its readings, Maintenance Items or Service Records didn't happen. Another user's are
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

function ownVehicle(userId: string, id: string) {
  return and(eq(schema.vehicle.id, id), eq(schema.vehicle.userId, userId));
}

function ownReading(userId: string, id: string) {
  return and(eq(schema.mileageReading.id, id), eq(schema.mileageReading.userId, userId));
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
  const { timeZone } = await getPreferences(db, userId);
  // ISO calendar dates sort as strings.
  return date > calendarDateIn(timeZone ?? "UTC");
}

/** Every dated mileage known for each of `vehicleIds`: their Mileage Readings and their Service Records'. */
async function mileagesFor(db: Database, vehicleIds: string[]): Promise<Map<string, DatedMileage[]>> {
  const byVehicle = new Map<string, DatedMileage[]>(vehicleIds.map((id) => [id, []]));
  if (vehicleIds.length === 0) return byVehicle;
  const readings = await db
    .select({ vehicleId: schema.mileageReading.vehicleId, date: schema.mileageReading.date, mileage: schema.mileageReading.mileage })
    .from(schema.mileageReading)
    .where(inArray(schema.mileageReading.vehicleId, vehicleIds));
  const records = await db
    .select({ vehicleId: schema.serviceRecord.vehicleId, date: schema.serviceRecord.date, mileage: schema.serviceRecord.mileage })
    .from(schema.serviceRecord)
    .where(inArray(schema.serviceRecord.vehicleId, vehicleIds));
  for (const { vehicleId, date, mileage } of [...readings, ...records]) byVehicle.get(vehicleId)?.push({ date, mileage });
  return byVehicle;
}

/** The latest mileage of each of `vehicleIds`, or null for one with no reading. */
export async function latestMileages(db: Database, vehicleIds: string[]): Promise<Map<string, number | null>> {
  const mileages = await mileagesFor(db, vehicleIds);
  return new Map([...mileages].map(([id, dated]) => [id, latestMileage(dated)?.mileage ?? null]));
}

/** The user's Vehicles matching `where`, oldest first, each with its latest mileage. */
async function vehiclesWhere(db: Database, userId: string, where?: SQL): Promise<Vehicle[]> {
  const rows = await db
    .select(vehicleColumns)
    .from(schema.vehicle)
    .where(and(eq(schema.vehicle.userId, userId), where))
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

/** The user's active Vehicles, or with `archived`, their archived ones; oldest first. */
export function listVehicles(db: Database, userId: string, { archived }: VehicleFilter): Promise<Vehicle[]> {
  return vehiclesWhere(db, userId, archived ? isNotNull(schema.vehicle.archivedAt) : isNull(schema.vehicle.archivedAt));
}

/** One of the user's Vehicles, or undefined if they have no such Vehicle. */
async function findVehicle(db: Database, userId: string, id: string) {
  const [vehicle] = await vehiclesWhere(db, userId, eq(schema.vehicle.id, id));
  return vehicle;
}

/** One of the user's Vehicles, archived or not, with its readings; undefined if they have no such Vehicle. */
export async function getVehicle(db: Database, userId: string, id: string): Promise<VehicleWithReadings | undefined> {
  if (!isId(id)) return undefined;
  const vehicle = await findVehicle(db, userId, id);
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
  userId: string,
  { maintenanceItems = [], ...details }: VehicleCreate,
): Promise<Vehicle> {
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(schema.vehicle)
      .values({ userId, ...details })
      .returning({ id: schema.vehicle.id });
    if (maintenanceItems.length > 0) {
      // Postgres numbers each row's `seq` in the order of the values, which keeps them in the order given.
      await tx
        .insert(schema.maintenanceItem)
        .values(maintenanceItems.map(({ name, ...schedule }) => ({ userId, vehicleId: row!.id, name, ...scheduleOf(schedule) })));
    }
    return row!.id;
  });
  return (await findVehicle(db, userId, id))!;
}

/** Saves the changes in `update` to one of the user's Vehicles; `archived` archives or unarchives it. */
export async function updateVehicle(
  db: Database,
  userId: string,
  id: string,
  { archived, ...details }: VehicleUpdate,
): Promise<Vehicle | VehicleFailure> {
  const [current] = await db
    .select({ archivedAt: schema.vehicle.archivedAt })
    .from(schema.vehicle)
    .where(ownVehicle(userId, id));
  if (!current) return { error: "not_found" };
  // Archiving an archived Vehicle keeps when it was first archived.
  const archivedAt = archived === undefined ? undefined : archived ? (current.archivedAt ?? new Date()) : null;
  const changes = { ...details, ...(archivedAt === undefined ? {} : { archivedAt }) };
  if (Object.keys(changes).length > 0) await db.update(schema.vehicle).set(changes).where(ownVehicle(userId, id));
  return (await findVehicle(db, userId, id)) ?? { error: "not_found" };
}

/** Records a reading for one of the user's Vehicles, dated today or earlier; a Vehicle has at most one per date. */
export async function createMileageReading(
  db: Database,
  userId: string,
  input: MileageReadingCreate,
): Promise<MileageReading | VehicleFailure> {
  const [vehicle] = await db.select({ id: schema.vehicle.id }).from(schema.vehicle).where(ownVehicle(userId, input.vehicleId));
  if (!vehicle) return { error: "vehicle_not_found" };
  if (await isAfterToday(db, userId, input.date)) return { error: "reading_in_future" };
  return onePerDate(async () => {
    const [row] = await db
      .insert(schema.mileageReading)
      .values({ userId, ...input })
      .returning(readingColumns);
    return row!;
  });
}

/** Saves the changes in `update` to one of the user's readings; it stays dated today or earlier. */
export async function updateMileageReading(
  db: Database,
  userId: string,
  id: string,
  update: MileageReadingUpdate,
): Promise<MileageReading | VehicleFailure> {
  if (Object.keys(update).length === 0) {
    const [current] = await db.select(readingColumns).from(schema.mileageReading).where(ownReading(userId, id));
    return current ?? { error: "not_found" };
  }
  if (update.date !== undefined && (await isAfterToday(db, userId, update.date))) return { error: "reading_in_future" };
  return onePerDate(async () => {
    const [row] = await db
      .update(schema.mileageReading)
      .set(update)
      .where(ownReading(userId, id))
      .returning(readingColumns);
    return row ?? ({ error: "not_found" } as const);
  });
}

export async function deleteMileageReading(
  db: Database,
  userId: string,
  id: string,
): Promise<{ deleted: true } | VehicleFailure> {
  const deleted = await db
    .delete(schema.mileageReading)
    .where(ownReading(userId, id))
    .returning({ id: schema.mileageReading.id });
  return deleted.length > 0 ? { deleted: true } : { error: "not_found" };
}

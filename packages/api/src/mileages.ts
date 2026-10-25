import { schema, type Database } from "@adulting/database";
import { latestMileage, type DatedMileage } from "@adulting/shared";
import { inArray } from "drizzle-orm";

// A Vehicle's mileage, from its Mileage Readings and its Service Records.

/** Every dated mileage known for each of `vehicleIds`: their Mileage Readings and their Service Records'. */
export async function mileagesFor(db: Database, vehicleIds: string[]): Promise<Map<string, DatedMileage[]>> {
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

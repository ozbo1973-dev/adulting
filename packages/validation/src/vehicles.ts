import { z } from "zod";
import { STARTING_ITEMS_MAX, startingItemSchema } from "./maintenance";
import { MILEAGE_MAX } from "./mileage";

// The contract for /api/v1/vehicles and /mileage-readings, shared by the API and the web app.

export const VEHICLE_NAME_MAX_LENGTH = 100;

/** The oldest model year a Vehicle takes; the newest is next year's, as models go on sale early. */
const VEHICLE_YEAR_MIN = 1886;

/** The largest purchase price taken, in cents: a hundred million dollars. */
const PURCHASE_PRICE_MAX_CENTS = 10_000_000_000;

/** An optional text detail: blank is the same as none, and none is null. */
export function detailSchema(max: number, tooLong: string) {
  return z
    .string()
    .trim()
    .max(max, tooLong)
    .transform((text) => (text === "" ? null : text))
    .nullable()
    .optional();
}

/** A Vehicle's own details. */
const vehicleDetailsSchema = z.strictObject({
  name: z
    .string("Enter a vehicle name")
    .trim()
    .min(1, "Enter a vehicle name")
    .max(VEHICLE_NAME_MAX_LENGTH, `Use at most ${VEHICLE_NAME_MAX_LENGTH} characters`),
  year: z
    .int("Enter a model year, e.g. 2019")
    .min(VEHICLE_YEAR_MIN, "Enter a model year, e.g. 2019")
    .refine((year) => year <= new Date().getFullYear() + 1, "Enter a model year, e.g. 2019")
    .nullable()
    .optional(),
  make: detailSchema(50, "Use at most 50 characters for the make"),
  model: detailSchema(50, "Use at most 50 characters for the model"),
  vin: detailSchema(17, "A VIN has at most 17 characters"),
  licensePlate: detailSchema(20, "Use at most 20 characters for the license plate"),
  purchaseDate: z.iso.date("Enter a purchase date").nullable().optional(),
  purchasePriceCents: z
    .int("Enter a purchase price in dollars and cents")
    .min(0, "Enter a purchase price of zero or more")
    .max(PURCHASE_PRICE_MAX_CENTS, "Enter a smaller purchase price")
    .nullable()
    .optional(),
});

/** A new Vehicle, with the Maintenance Items ticked from the suggested starting list, if any. */
export const vehicleCreateSchema = vehicleDetailsSchema.extend({
  maintenanceItems: z
    .array(startingItemSchema)
    .max(STARTING_ITEMS_MAX, `Add at most ${STARTING_ITEMS_MAX} maintenance items at once`)
    .optional(),
});

export type VehicleCreate = z.infer<typeof vehicleCreateSchema>;

/** A partial update: only the fields sent change; null clears a detail. `archived` archives or unarchives. */
export const vehicleUpdateSchema = vehicleDetailsSchema.partial().extend({ archived: z.boolean().optional() });

export type VehicleUpdate = z.infer<typeof vehicleUpdateSchema>;

/** Which Vehicles to list: active ones unless `archived=true`. */
export const vehicleFilterSchema = z.object({
  archived: z
    .enum(["true", "false"])
    .optional()
    .transform((archived) => archived === "true"),
});

export type VehicleFilter = z.infer<typeof vehicleFilterSchema>;

export const mileageReadingCreateSchema = z.strictObject({
  vehicleId: z.uuid("Choose a vehicle"),
  date: z.iso.date("Enter a date"),
  mileage: z
    .int("Enter the mileage in whole miles")
    .min(0, "Enter the mileage in whole miles")
    .max(MILEAGE_MAX, "Enter a smaller mileage"),
});

export type MileageReadingCreate = z.infer<typeof mileageReadingCreateSchema>;

/** A partial update: only the fields sent change. A reading stays with its Vehicle. */
export const mileageReadingUpdateSchema = mileageReadingCreateSchema.omit({ vehicleId: true }).partial();

export type MileageReadingUpdate = z.infer<typeof mileageReadingUpdateSchema>;

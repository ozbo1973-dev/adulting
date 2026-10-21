import { z } from "zod";
import { MILEAGE_MAX } from "./mileage";
import { detailSchema } from "./vehicles";

// The contract for /api/v1/service-records, shared by the API and the web app.

export const SERVICE_RECORD_SHOP_MAX_LENGTH = 100;

export const SERVICE_RECORD_NOTES_MAX_LENGTH = 1_000;

/** The largest cost taken, in cents: a million dollars. */
const COST_MAX_CENTS = 100_000_000;

/** The most Maintenance Items one record completes: more than any Vehicle keeps up with. */
const COMPLETED_ITEMS_MAX = 100;

export const serviceRecordCreateSchema = z.strictObject({
  vehicleId: z.uuid("Choose a vehicle"),
  date: z.iso.date("Enter the date of the service"),
  mileage: z
    .int("Enter the mileage at the service in whole miles")
    .min(0, "Enter the mileage at the service in whole miles")
    .max(MILEAGE_MAX, "Enter a smaller mileage"),
  costCents: z
    .int("Enter the cost in dollars and cents")
    .min(0, "Enter a cost of zero or more")
    .max(COST_MAX_CENTS, "Enter a smaller cost")
    .nullable()
    .optional(),
  shop: detailSchema(SERVICE_RECORD_SHOP_MAX_LENGTH, `Use at most ${SERVICE_RECORD_SHOP_MAX_LENGTH} characters for the shop`),
  notes: detailSchema(SERVICE_RECORD_NOTES_MAX_LENGTH, `Use at most ${SERVICE_RECORD_NOTES_MAX_LENGTH} characters for the notes`),
  /** The Vehicle's Maintenance Items this record completes; none for a one-off repair. */
  maintenanceItemIds: z
    .array(z.uuid("Choose maintenance items of this vehicle"))
    .max(COMPLETED_ITEMS_MAX, `Choose at most ${COMPLETED_ITEMS_MAX} maintenance items`)
    .transform((ids) => [...new Set(ids)])
    .default([]),
});

export type ServiceRecordCreate = z.infer<typeof serviceRecordCreateSchema>;

/**
 * A partial update: only the fields sent change, and null clears a detail. `maintenanceItemIds`, when sent, is
 * the whole set the record completes. A record stays with its Vehicle.
 */
export const serviceRecordUpdateSchema = serviceRecordCreateSchema
  .omit({ vehicleId: true })
  .extend({ maintenanceItemIds: serviceRecordCreateSchema.shape.maintenanceItemIds.removeDefault().optional() })
  .partial();

export type ServiceRecordUpdate = z.infer<typeof serviceRecordUpdateSchema>;

/** Which Service Records to list: every one of the user's, or one Vehicle's. */
export const serviceRecordFilterSchema = z.object({ vehicleId: z.uuid().optional() });

export type ServiceRecordFilter = z.infer<typeof serviceRecordFilterSchema>;

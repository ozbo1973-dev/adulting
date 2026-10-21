import { MAINTENANCE_REPEATS, type MaintenanceSchedule } from "@adulting/shared";
import { z } from "zod";
import { MILEAGE_MAX } from "./mileage";

// The contract for /api/v1/maintenance-items, shared by the API and the web app.

export const MAINTENANCE_ITEM_NAME_MAX_LENGTH = 100;

/** The longest date interval taken: ten years. */
const INTERVAL_MONTHS_MAX = 120;

/** The longest mileage interval taken. */
const INTERVAL_MILES_MAX = 1_000_000;

const mileageSchema = (message: string) =>
  z.int(message).min(0, message).max(MILEAGE_MAX, "Enter a smaller mileage").nullable().optional();

/** A Maintenance Item's own fields; which of them its repeat mode needs is checked by `maintenanceScheduleIssue`. */
const itemFieldSchemas = {
  name: z
    .string("Enter a name, e.g. Oil change")
    .trim()
    .min(1, "Enter a name, e.g. Oil change")
    .max(MAINTENANCE_ITEM_NAME_MAX_LENGTH, `Use at most ${MAINTENANCE_ITEM_NAME_MAX_LENGTH} characters`),
  repeat: z.enum(MAINTENANCE_REPEATS, "Choose how it repeats"),
  intervalMonths: z
    .int("Enter the date interval in whole months")
    .min(1, "Enter the date interval in whole months")
    .max(INTERVAL_MONTHS_MAX, `Use an interval of at most ${INTERVAL_MONTHS_MAX} months`)
    .nullable()
    .optional(),
  intervalMiles: z
    .int("Enter the mileage interval in whole miles")
    .min(1, "Enter the mileage interval in whole miles")
    .max(INTERVAL_MILES_MAX, "Enter a smaller mileage interval")
    .nullable()
    .optional(),
  lastDoneDate: z.iso.date("Enter the date it was last done").nullable().optional(),
  lastDoneMileage: mileageSchema("Enter the mileage it was last done at in whole miles"),
  dueDate: z.iso.date("Enter the date it's next due").nullable().optional(),
  dueMileage: mileageSchema("Enter the mileage it's next due at in whole miles"),
};

/**
 * What's wrong with `schedule` for its repeat mode, or undefined when nothing is. Repeating from completion
 * takes a date interval, a mileage interval or both; on a fixed date, a date interval and the date it falls due;
 * one-time, no interval and a due date, a due mileage or both.
 */
export function maintenanceScheduleIssue(schedule: MaintenanceSchedule): string | undefined {
  const { repeat, intervalMonths, intervalMiles, dueDate, dueMileage } = schedule;
  switch (repeat) {
    case "from_completion":
      if (intervalMonths === null && intervalMiles === null) return "Enter how often it's due, in months, miles or both";
      return undefined;
    case "fixed_date":
      if (intervalMiles !== null || dueMileage !== null) return "An item on a fixed date repeats by date only";
      if (intervalMonths === null) return "Enter how many months apart it falls due";
      if (dueDate === null) return "Enter the date it next falls due";
      return undefined;
    case "one_time":
      if (intervalMonths !== null || intervalMiles !== null) return "A one-time item has no interval";
      if (dueDate === null && dueMileage === null) return "Enter when it's due, by date, mileage or both";
      return undefined;
  }
}

/** A schedule's fields from a create or update, with each one not sent as none. */
export function scheduleOf(item: Partial<MaintenanceSchedule> & Pick<MaintenanceSchedule, "repeat">): MaintenanceSchedule {
  return {
    repeat: item.repeat,
    intervalMonths: item.intervalMonths ?? null,
    intervalMiles: item.intervalMiles ?? null,
    lastDoneDate: item.lastDoneDate ?? null,
    lastDoneMileage: item.lastDoneMileage ?? null,
    dueDate: item.dueDate ?? null,
    dueMileage: item.dueMileage ?? null,
  };
}

/** A new item's fields: it repeats from completion unless `repeat` says otherwise. */
const newItemFieldSchemas = { ...itemFieldSchemas, repeat: itemFieldSchemas.repeat.default("from_completion") };

/** Refuses an item whose schedule doesn't fit its repeat mode. */
function fitsItsRepeatMode(item: Partial<MaintenanceSchedule> & Pick<MaintenanceSchedule, "repeat">, ctx: z.RefinementCtx) {
  const issue = maintenanceScheduleIssue(scheduleOf(item));
  if (issue !== undefined) ctx.addIssue({ code: "custom", message: issue });
}

/** A new Maintenance Item for a Vehicle; it repeats from completion unless `repeat` says otherwise. */
export const maintenanceItemCreateSchema = z
  .strictObject({ vehicleId: z.uuid("Choose a vehicle"), ...newItemFieldSchemas })
  .superRefine(fitsItsRepeatMode);

export type MaintenanceItemCreate = z.infer<typeof maintenanceItemCreateSchema>;

/** The most starting Maintenance Items a new Vehicle takes. */
export const STARTING_ITEMS_MAX = 50;

/** A Maintenance Item added with a new Vehicle, so it has no `vehicleId` yet. */
export const startingItemSchema = z.strictObject(newItemFieldSchemas).superRefine(fitsItsRepeatMode);

export type StartingItem = z.infer<typeof startingItemSchema>;

/**
 * A partial update: only the fields sent change, and null clears one; a due date or mileage set directly is
 * the manual override. The item as changed must still fit its repeat mode, which the API checks. An item stays
 * with its Vehicle.
 */
export const maintenanceItemUpdateSchema = z.strictObject(itemFieldSchemas).partial();

export type MaintenanceItemUpdate = z.infer<typeof maintenanceItemUpdateSchema>;

/** Which Maintenance Items to list: every one of the user's, or one Vehicle's. */
export const maintenanceItemFilterSchema = z.object({ vehicleId: z.uuid().optional() });

export type MaintenanceItemFilter = z.infer<typeof maintenanceItemFilterSchema>;

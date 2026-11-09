import { sql } from "drizzle-orm";
import { bigint, check, date, foreignKey, index, integer, pgTable, text, time, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { household } from "./households";
import { maintenanceItem, vehicle } from "./vehicles";

/**
 * A scheduled time the user has to attend. `date` and `time` are on the wall clock in `time_zone`, the user's
 * when it was saved; `starts_at` is the instant they name, kept for ordering and for telling upcoming from past.
 *
 * It may be for a Vehicle, or one of its Maintenance Items (and so that Vehicle too). Each module that
 * Appointments can be for adds its own nullable link column here, so a link always has a foreign key.
 */
export const appointment = pgTable(
  "appointment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    time: time("time").notNull(),
    /** An IANA time zone, e.g. "America/Denver". */
    timeZone: text("time_zone").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    // Each null when the user hasn't given it.
    location: text("location"),
    notes: text("notes"),
    vehicleId: uuid("vehicle_id"),
    maintenanceItemId: uuid("maintenance_item_id"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    /** When the user marked it done, having attended it. */
    doneAt: timestamp("done_at", { withTimezone: true }),
    /**
     * How many minutes before it starts each of its Reminders is sent; empty for none. Copied from the user's
     * defaults when it's added, so changing them later leaves existing Appointments as they were.
     */
    reminderMinutes: integer("reminder_minutes").array().notNull(),
    /**
     * Whose lead times `reminder_minutes` are: whoever chose them for this Appointment. Everyone else in the Household
     * is reminded at their own Appointment Reminder lead time.
     */
    remindersSetBy: text("reminders_set_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Creation order, to list Appointments at the same time: created_at can tie, and ids are random.
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("appointment_household_id_starts_at_index").on(table.householdId, table.startsAt),
    // A linked Vehicle or item must be the Appointment's own Household's. Deleting one keeps the Appointment and
    // drops only the link: the migration sets just the link column to null (`SET NULL (vehicle_id)`), which Drizzle
    // can't declare, as nulling `household_id` too would fail.
    foreignKey({
      name: "appointment_vehicle_fk",
      columns: [table.vehicleId, table.householdId],
      foreignColumns: [vehicle.id, vehicle.householdId],
    }).onDelete("set null"),
    foreignKey({
      name: "appointment_maintenance_item_fk",
      columns: [table.maintenanceItemId, table.householdId],
      foreignColumns: [maintenanceItem.id, maintenanceItem.householdId],
    }).onDelete("set null"),
    // An Appointment for an item is for its Vehicle too; the API checks it's the item's own Vehicle.
    check("appointment_item_has_vehicle", sql`${table.maintenanceItemId} is null or ${table.vehicleId} is not null`),
  ],
);

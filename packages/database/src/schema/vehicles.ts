import { MAINTENANCE_REPEATS } from "@adulting/shared";
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  foreignKey,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  primaryKey,
  uuid,
} from "drizzle-orm/pg-core";
import { household } from "./households";

/** A Vehicle its Household keeps records for. An archived one (`archived_at` set) keeps its history. */
export const vehicle = pgTable(
  "vehicle",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // Identifying details and purchase information, each null when the user hasn't given it.
    year: integer("year"),
    make: text("make"),
    model: text("model"),
    vin: text("vin"),
    licensePlate: text("license_plate"),
    purchaseDate: date("purchase_date", { mode: "string" }),
    purchasePriceCents: bigint("purchase_price_cents", { mode: "number" }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Creation order for listing: created_at can tie (PGlite keeps only milliseconds), and ids are random.
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check("vehicle_purchase_price_cents_not_negative", sql`${table.purchasePriceCents} >= 0`),
    // Target of the composite foreign keys of `mileage_reading`, `maintenance_item` and `service_record`.
    unique("vehicle_id_household_id_unique").on(table.id, table.householdId),
  ],
);

/** An odometer reading for a Vehicle as of a date. */
export const mileageReading = pgTable(
  "mileage_reading",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    vehicleId: uuid("vehicle_id").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    mileage: integer("mileage").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check("mileage_reading_mileage_not_negative", sql`${table.mileage} >= 0`),
    // One reading per Vehicle per date, so a Vehicle's readings list in a single order.
    unique("mileage_reading_vehicle_id_date_unique").on(table.vehicleId, table.date),
    // A reading's Vehicle must be its own Household's; a Vehicle's readings go with it.
    foreignKey({
      name: "mileage_reading_vehicle_fk",
      columns: [table.vehicleId, table.householdId],
      foreignColumns: [vehicle.id, vehicle.householdId],
    }).onDelete("cascade"),
  ],
);

export const maintenanceRepeat = pgEnum("maintenance_repeat", MAINTENANCE_REPEATS);

/**
 * Something the Household keeps up with for a Vehicle. Its due point is worked out by `nextDue` in @adulting/shared:
 * `due_date`/`due_mileage` are the due point set directly (the manual override, a fixed date's due date, or a
 * one-time item's due point), and `last_done_*` its last completion (a one-time item is done once set).
 */
export const maintenanceItem = pgTable(
  "maintenance_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    vehicleId: uuid("vehicle_id").notNull(),
    name: text("name").notNull(),
    repeat: maintenanceRepeat("repeat").notNull(),
    intervalMonths: integer("interval_months"),
    intervalMiles: integer("interval_miles"),
    lastDoneDate: date("last_done_date", { mode: "string" }),
    lastDoneMileage: integer("last_done_mileage"),
    dueDate: date("due_date", { mode: "string" }),
    dueMileage: integer("due_mileage"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Creation order for listing: created_at can tie (PGlite keeps only milliseconds), and ids are random.
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check("maintenance_item_interval_months_positive", sql`${table.intervalMonths} > 0`),
    check("maintenance_item_interval_miles_positive", sql`${table.intervalMiles} > 0`),
    check("maintenance_item_last_done_mileage_not_negative", sql`${table.lastDoneMileage} >= 0`),
    check("maintenance_item_due_mileage_not_negative", sql`${table.dueMileage} >= 0`),
    // Target of `service_record_item`'s composite foreign key.
    unique("maintenance_item_id_household_id_unique").on(table.id, table.householdId),
    // An item's Vehicle must be its own Household's; a Vehicle's items go with it.
    foreignKey({
      name: "maintenance_item_vehicle_fk",
      columns: [table.vehicleId, table.householdId],
      foreignColumns: [vehicle.id, vehicle.householdId],
    }).onDelete("cascade"),
  ],
);

/**
 * Maintenance actually done on a Vehicle, or a renewal with its fee as the cost. Its mileage counts as a Mileage
 * Reading. The Maintenance Items it completed are in `service_record_item`.
 */
export const serviceRecord = pgTable(
  "service_record",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    vehicleId: uuid("vehicle_id").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    mileage: integer("mileage").notNull(),
    // Each null when the user hasn't given it.
    costCents: bigint("cost_cents", { mode: "number" }),
    shop: text("shop"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Creation order for listing records on the same date: created_at can tie, and ids are random.
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check("service_record_mileage_not_negative", sql`${table.mileage} >= 0`),
    check("service_record_cost_cents_not_negative", sql`${table.costCents} >= 0`),
    // Target of `service_record_item`'s composite foreign key.
    unique("service_record_id_household_id_unique").on(table.id, table.householdId),
    // A record's Vehicle must be its own Household's; a Vehicle's records go with it.
    foreignKey({
      name: "service_record_vehicle_fk",
      columns: [table.vehicleId, table.householdId],
      foreignColumns: [vehicle.id, vehicle.householdId],
    }).onDelete("cascade"),
  ],
);

/** A Maintenance Item a Service Record completed; both are the same Household's, on the same Vehicle. */
export const serviceRecordItem = pgTable(
  "service_record_item",
  {
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    serviceRecordId: uuid("service_record_id").notNull(),
    maintenanceItemId: uuid("maintenance_item_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.serviceRecordId, table.maintenanceItemId] }),
    // Deleting either the record or the item drops the link.
    foreignKey({
      name: "service_record_item_record_fk",
      columns: [table.serviceRecordId, table.householdId],
      foreignColumns: [serviceRecord.id, serviceRecord.householdId],
    }).onDelete("cascade"),
    foreignKey({
      name: "service_record_item_item_fk",
      columns: [table.maintenanceItemId, table.householdId],
      foreignColumns: [maintenanceItem.id, maintenanceItem.householdId],
    }).onDelete("cascade"),
  ],
);

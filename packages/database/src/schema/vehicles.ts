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
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";

/** A Vehicle the user keeps records for. An archived one (`archived_at` set) keeps its history. */
export const vehicle = pgTable(
  "vehicle",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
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
    // Target of `mileage_reading`'s and `maintenance_item`'s composite foreign keys.
    unique("vehicle_id_user_id_unique").on(table.id, table.userId),
  ],
);

/** An odometer reading for a Vehicle as of a date. */
export const mileageReading = pgTable(
  "mileage_reading",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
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
    // A reading's Vehicle must be its own user's; a Vehicle's readings go with it.
    foreignKey({
      name: "mileage_reading_vehicle_fk",
      columns: [table.vehicleId, table.userId],
      foreignColumns: [vehicle.id, vehicle.userId],
    }).onDelete("cascade"),
  ],
);

export const maintenanceRepeat = pgEnum("maintenance_repeat", MAINTENANCE_REPEATS);

/**
 * Something the user keeps up with for a Vehicle. Its due point is worked out by `nextDue` in @adulting/shared:
 * `due_date`/`due_mileage` are the due point set directly (the manual override, a fixed date's due date, or a
 * one-time item's due point), and `last_done_*` its last completion (a one-time item is done once set).
 */
export const maintenanceItem = pgTable(
  "maintenance_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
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
    // An item's Vehicle must be its own user's; a Vehicle's items go with it.
    foreignKey({
      name: "maintenance_item_vehicle_fk",
      columns: [table.vehicleId, table.userId],
      foreignColumns: [vehicle.id, vehicle.userId],
    }).onDelete("cascade"),
  ],
);

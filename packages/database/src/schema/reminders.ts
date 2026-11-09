import { sql } from "drizzle-orm";
import { bigint, index, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { appointment } from "./appointments";
import { user } from "./auth";
import { dueDate } from "./finance";
import { household } from "./households";
import { maintenanceItem } from "./vehicles";

/**
 * Where a delivery's email is: `pending` until a sweep sends it (a failed send stays pending and is retried), then
 * `sent`, or skipped as `late` (more than 24 hours late), `off` (the user turned the source's emails off) or
 * `withdrawn` (its source no longer sends it, e.g. an Appointment cancelled while its email waited on a retry).
 */
export const reminderEmailStatus = pgEnum("reminder_email_status", ["pending", "sent", "late", "off", "withdrawn"]);

/**
 * One intended send of a Reminder to one person in the Household, worked out when its source is saved and sent by the reminder sweep once
 * `send_at` passes. `delivery_key` names the send (e.g. an Appointment, its start and the offset, a Maintenance
 * Item, its due point and whether it's Due Soon or Overdue, or a Due Date and its occurrence), so saving the source again never adds a second row for
 * it for that person (`delivery_key` and `user_id` are unique together), and a sent row is kept so it isn't sent again.
 *
 * Each source adds its own nullable column here, so a row always has a foreign key to what it reminds of.
 */
export const reminderDelivery = pgTable(
  "reminder_delivery",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The Household it's sent for; someone no longer in it isn't sent it. */
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    deliveryKey: text("delivery_key").notNull(),
    // Deleting the Appointment deletes its sends, sent or not.
    appointmentId: uuid("appointment_id").references(() => appointment.id, { onDelete: "cascade" }),
    // Deleting the Maintenance Item deletes its sends, sent or not.
    maintenanceItemId: uuid("maintenance_item_id").references(() => maintenanceItem.id, { onDelete: "cascade" }),
    // Deleting the Due Date deletes its sends, sent or not.
    dueDateId: uuid("due_date_id").references(() => dueDate.id, { onDelete: "cascade" }),
    sendAt: timestamp("send_at", { withTimezone: true }).notNull(),
    /** When a sweep claimed it and created its Reminder; null while it's pending. */
    sentAt: timestamp("sent_at", { withTimezone: true }),
    /**
     * Its email, once its in-app Reminder is created; null while it's pending, when its source was gone by then, or
     * for one sent before Reminders were emailed.
     */
    emailStatus: reminderEmailStatus("email_status"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("reminder_delivery_delivery_key_user_id_unique").on(table.deliveryKey, table.userId),
    index("reminder_delivery_household_id_index").on(table.householdId),
    // What each sweep looks for: pending sends, soonest first.
    index("reminder_delivery_pending_index").on(table.sendAt).where(sql`${table.sentAt} is null`),
    index("reminder_delivery_appointment_id_index").on(table.appointmentId),
    index("reminder_delivery_maintenance_item_id_index").on(table.maintenanceItemId),
    index("reminder_delivery_due_date_id_index").on(table.dueDateId),
    // What each sweep emails: those whose email is still to send, or to retry.
    index("reminder_delivery_email_pending_index").on(table.sendAt).where(sql`${table.emailStatus} = 'pending'`),
  ],
);

/**
 * A Reminder sent to one person in the app, by a sweep, for one delivery. It keeps its own text, so it reads the same
 * after its source changes or is deleted; `delivery_key` and `user_id` are unique together, so a delivery creates at
 * most one. It's only shown while its person is in `household_id`, so leaving a Household leaves its Reminders.
 */
export const reminder = pgTable(
  "reminder",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    deliveryKey: text("delivery_key").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    /** When the user marked it read; null while it's unread. */
    readAt: timestamp("read_at", { withTimezone: true }),
    /** When it was sent. */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Send order, for the inbox: one sweep sends many at once, so created_at ties, and ids are random.
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
  },
  (table) => [
    unique("reminder_delivery_key_user_id_unique").on(table.deliveryKey, table.userId),
    index("reminder_household_id_index").on(table.householdId),
    index("reminder_user_id_seq_index").on(table.userId, table.seq),
    index("reminder_unread_index").on(table.userId).where(sql`${table.readAt} is null`),
  ],
);

// What the Reminder sweep needs of each Reminder Source: an Appointment, a Maintenance Item or a Due Date.

import type { Database, schema } from "@adulting/database";
import type { DueSoonOrOverdue, ReminderText } from "@adulting/shared";
import type { Writer } from "./writer";

/** Null before the user has saved any preferences. */
export type ReminderPreferences = typeof schema.userPreferences.$inferSelect | null;

export type RemindedRecord = {
  /** What its send `deliveryKey` says to `userId`, or undefined once it no longer calls for that send (it's withdrawn). */
  text: (deliveryKey: string, userId: string) => ReminderText | undefined;
  /** Where in the app its emails link to, e.g. "/appointments#appointment-…". */
  link: string;
};

export type ReminderSource = {
  /** The `reminder_delivery` column naming its record; a delivery has exactly one set. */
  column: "appointmentId" | "maintenanceItemId" | "dueDateId";
  /** A record deleted since its send was claimed is left out. */
  load: (db: Writer, ids: string[]) => Promise<Map<string, RemindedRecord>>;
  /** What its emails call it, in how to turn them off, e.g. "Appointment". */
  kind: string;
  emailsOn: (preferences: ReminderPreferences) => boolean;
  /** Runs in the sweep's transaction after its sends are claimed, with the ids of its records among them. */
  afterSent?: (tx: Writer, ids: string[]) => Promise<void>;
  /**
   * For a source whose records fall Due Soon and then Overdue: loads the user's records with these ids, and returns
   * the status a Reminder about one of them shows now, by its record's id and its send's delivery key (a Due Date's
   * goes by the date it's about); null when it's neither, or its record is deleted.
   */
  dueStatuses?: (db: Database, userId: string, ids: string[]) => Promise<ReminderDueStatus>;
};

export type ReminderDueStatus = (id: string, deliveryKey: string) => DueSoonOrOverdue | null;

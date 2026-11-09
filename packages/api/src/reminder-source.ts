// What the Reminder sweep needs of each Reminder Source: an Appointment, a Maintenance Item or a Due Date.

import type { Database, schema } from "@adulting/database";
import type { DueSoonOrOverdue, ReminderText } from "@adulting/shared";
import type { Writer } from "./writer";

/** A user's preferences row, or null before they've saved any. */
export type ReminderPreferences = typeof schema.userPreferences.$inferSelect | null;

/** One record a Reminder is about, loaded for the sends a sweep has in hand. */
export type RemindedRecord = {
  /** What its send `deliveryKey` says to `userId`, or undefined once it no longer calls for that send (it's withdrawn). */
  text: (deliveryKey: string, userId: string) => ReminderText | undefined;
  /** Where in the app its emails link to, e.g. "/appointments#appointment-…". */
  link: string;
};

/** A kind of record Reminders are about, as the sweep sends its Reminders and emails them. */
export type ReminderSource = {
  /** The `reminder_delivery` column naming its record; a delivery has exactly one set. */
  column: "appointmentId" | "maintenanceItemId" | "dueDateId";
  /** Its records with these ids, by id; one deleted since is left out. */
  load: (db: Writer, ids: string[]) => Promise<Map<string, RemindedRecord>>;
  /** What its emails call it, in how to turn them off, e.g. "Appointment". */
  kind: string;
  /** Whether the user wants its Reminders emailed. */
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

/** The status a Reminder shows now, by the id of the record it's about and its send's delivery key. */
export type ReminderDueStatus = (id: string, deliveryKey: string) => DueSoonOrOverdue | null;

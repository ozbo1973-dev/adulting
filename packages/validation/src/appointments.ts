import { z } from "zod";
import { calendarChoiceSchema } from "./calendars";
import { reminderMinutesSchema } from "./reminders";
import { detailSchema } from "./vehicles";

// The contract for /api/v1/appointments, shared by the API and the web app.

export const APPOINTMENT_TITLE_MAX_LENGTH = 100;

export const APPOINTMENT_LOCATION_MAX_LENGTH = 200;

export const APPOINTMENT_NOTES_MAX_LENGTH = 1_000;

/** An Appointment's own fields. Its date and time are on the wall clock in the user's time zone. */
const appointmentFieldSchemas = {
  title: z
    .string("Enter a title, e.g. Oil change")
    .trim()
    .min(1, "Enter a title, e.g. Oil change")
    .max(APPOINTMENT_TITLE_MAX_LENGTH, `Use at most ${APPOINTMENT_TITLE_MAX_LENGTH} characters for the title`),
  date: z.iso.date("Enter the date of the appointment"),
  time: z.iso.time({ precision: -1, error: "Enter the time of the appointment, e.g. 09:30" }),
  location: detailSchema(APPOINTMENT_LOCATION_MAX_LENGTH, `Use at most ${APPOINTMENT_LOCATION_MAX_LENGTH} characters for the location`),
  notes: detailSchema(APPOINTMENT_NOTES_MAX_LENGTH, `Use at most ${APPOINTMENT_NOTES_MAX_LENGTH} characters for the notes`),
  /** What it's for, if anything: a Vehicle, or one of a Vehicle's Maintenance Items (and so that Vehicle too). */
  vehicleId: z.uuid("Choose one of your vehicles").nullable().optional(),
  maintenanceItemId: z.uuid("Choose one of your maintenance items").nullable().optional(),
  /** When its Reminders are sent, in minutes before it starts. A new one takes the user's defaults unless it's sent. */
  reminderMinutes: reminderMinutesSchema.optional(),
  /**
   * The connected calendar it's added to, as an event kept in step with it, or null for none; at most one. A new one
   * is added to none unless it's sent, and an update leaves it where it is unless it's sent.
   */
  calendar: calendarChoiceSchema.nullable().optional(),
};

export const appointmentCreateSchema = z.strictObject(appointmentFieldSchemas);

export type AppointmentCreate = z.infer<typeof appointmentCreateSchema>;

/**
 * A partial update: only the fields sent change, and null clears a detail or link. `cancelled` cancels the
 * Appointment or restores it; `done` marks it done, having attended it, or not.
 */
export const appointmentUpdateSchema = z
  .strictObject({
    ...appointmentFieldSchemas,
    cancelled: z.boolean("Say whether it's cancelled"),
    done: z.boolean("Say whether it's done"),
  })
  .partial();

export type AppointmentUpdate = z.infer<typeof appointmentUpdateSchema>;

/** Which Appointments to list: all of the user's, or those yet to start or already started. */
export const appointmentFilterSchema = z.object({ when: z.enum(["upcoming", "past"]).optional() });

export type AppointmentFilter = z.infer<typeof appointmentFilterSchema>;

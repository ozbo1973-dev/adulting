import { schema } from "@adulting/database";
import {
  DEFAULT_APPOINTMENT_REMINDER_EMAILS,
  appointmentReminder,
  appointmentReminderSends,
  type ReminderText,
} from "@adulting/shared";
import { and, eq, inArray, isNull, notInArray } from "drizzle-orm";
import type { ReminderSource } from "./reminder-source";
import type { Writer } from "./writer";

const delivery = schema.reminderDelivery;

/**
 * Works out the sends of one of the user's Appointments again, after it's added or changed: one per Reminder it
 * has, none once it's cancelled or done. A pending send it no longer makes is dropped; a sent one is kept, so it
 * isn't sent twice. A send already due when it's saved is left out, as the time to remind of it has passed. Deleting
 * an Appointment deletes its sends with it.
 */
export async function scheduleAppointmentReminders(db: Writer, userId: string, appointmentId: string) {
  const [appointment] = await db
    .select({
      startsAt: schema.appointment.startsAt,
      reminderMinutes: schema.appointment.reminderMinutes,
      cancelledAt: schema.appointment.cancelledAt,
      doneAt: schema.appointment.doneAt,
    })
    .from(schema.appointment)
    .where(and(eq(schema.appointment.id, appointmentId), eq(schema.appointment.userId, userId)));
  const sends =
    appointment && appointment.cancelledAt === null && appointment.doneAt === null
      ? appointmentReminderSends({ id: appointmentId, ...appointment })
      : [];
  const keys = sends.map((send) => send.deliveryKey);
  await db
    .delete(delivery)
    .where(
      and(
        eq(delivery.appointmentId, appointmentId),
        isNull(delivery.sentAt),
        keys.length === 0 ? undefined : notInArray(delivery.deliveryKey, keys),
      ),
    );
  const now = new Date();
  const toSend = sends.filter((send) => send.sendAt > now);
  if (toSend.length > 0) {
    await db
      .insert(delivery)
      .values(toSend.map((send) => ({ userId, appointmentId, ...send })))
      .onConflictDoNothing({ target: delivery.deliveryKey });
  }
}

/** The Appointments with these ids, with what their Reminders need. */
function remindedAppointments(db: Writer, ids: string[]) {
  return db
    .select({
      id: schema.appointment.id,
      title: schema.appointment.title,
      date: schema.appointment.date,
      time: schema.appointment.time,
      timeZone: schema.appointment.timeZone,
      location: schema.appointment.location,
      startsAt: schema.appointment.startsAt,
      reminderMinutes: schema.appointment.reminderMinutes,
      cancelledAt: schema.appointment.cancelledAt,
      doneAt: schema.appointment.doneAt,
      userTimeZone: schema.userPreferences.timeZone,
    })
    .from(schema.appointment)
    .leftJoin(schema.userPreferences, eq(schema.userPreferences.userId, schema.appointment.userId))
    .where(inArray(schema.appointment.id, ids));
}

type RemindedAppointment = Awaited<ReturnType<typeof remindedAppointments>>[number];

/**
 * What the send `deliveryKey` of `appointment` says, or undefined once it no longer sends it: it was cancelled, marked
 * done, or moved, or its Reminder was removed, since the send was due.
 */
function appointmentReminderText(appointment: RemindedAppointment, deliveryKey: string): ReminderText | undefined {
  if (appointment.cancelledAt !== null || appointment.doneAt !== null) return undefined;
  if (!appointmentReminderSends(appointment).some((send) => send.deliveryKey === deliveryKey)) return undefined;
  // Postgres gives the time as "HH:MM:SS"; Appointments are to the minute.
  return appointmentReminder({ ...appointment, time: appointment.time.slice(0, 5) }, appointment.userTimeZone);
}

/** Appointments, as a Reminder Source. */
export const appointmentReminderSource: ReminderSource = {
  column: "appointmentId",
  kind: "Appointment",
  emailsOn: (preferences) => preferences?.appointmentReminderEmails ?? DEFAULT_APPOINTMENT_REMINDER_EMAILS,
  load: async (db, ids) =>
    new Map(
      (await remindedAppointments(db, ids)).map((appointment) => [
        appointment.id,
        {
          link: `/appointments#appointment-${appointment.id}`,
          text: (deliveryKey) => appointmentReminderText(appointment, deliveryKey),
        },
      ]),
    ),
};

import { schema } from "@adulting/database";
import {
  withDefaults,
  appointmentReminder,
  appointmentReminderSends,
  type ReminderText,
} from "@adulting/shared";
import { and, eq, inArray, isNull, notInArray } from "drizzle-orm";
import { householdOwner } from "./households";
import type { ReminderSource } from "./reminder-source";
import type { Writer } from "./writer";

const delivery = schema.reminderDelivery;

/**
 * Works out the sends of one of the Household's Appointments again, after it's added or changed: one per Reminder
 * it has, none once it's cancelled or done. A pending send it no longer makes is dropped; a sent one is kept, so it
 * isn't sent twice. A send already due when it's saved is left out, as the time to remind of it has passed. Deleting
 * an Appointment deletes its sends with it. They're sent to the Household's Owner until Partners are (#131).
 */
export async function scheduleAppointmentReminders(db: Writer, householdId: string, appointmentId: string) {
  const [appointment] = await db
    .select({
      startsAt: schema.appointment.startsAt,
      reminderMinutes: schema.appointment.reminderMinutes,
      cancelledAt: schema.appointment.cancelledAt,
      doneAt: schema.appointment.doneAt,
    })
    .from(schema.appointment)
    .where(and(eq(schema.appointment.id, appointmentId), eq(schema.appointment.householdId, householdId)));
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
    const userId = await householdOwner(db, householdId);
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
    // Reminders go to the Household's Owner until Partners are (#131), so they read in the Owner's time zone.
    .innerJoin(
      schema.householdMember,
      and(eq(schema.householdMember.householdId, schema.appointment.householdId), eq(schema.householdMember.role, "owner")),
    )
    .leftJoin(schema.userPreferences, eq(schema.userPreferences.userId, schema.householdMember.userId))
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
  return appointmentReminder({ ...appointment, time: appointment.time.slice(0, 5) }, withDefaults({ timeZone: appointment.userTimeZone }).timeZone);
}

/** Appointments, as a Reminder Source. */
export const appointmentReminderSource: ReminderSource = {
  column: "appointmentId",
  kind: "Appointment",
  emailsOn: (preferences) => withDefaults(preferences).appointmentReminderEmails,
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

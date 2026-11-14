import { schema } from "@adulting/database";
import {
  withDefaults,
  appointmentReminder,
  appointmentReminderSends,
  type ReminderText,
} from "@adulting/shared";
import { and, eq, inArray } from "drizzle-orm";
import { reminderRecipients, scheduleSends, type ReminderRecipient } from "./reminder-schedule";
import type { ReminderSource } from "./reminder-source";
import type { Writer } from "./writer";

/** Each person's lead times for an Appointment: its own for whoever set them, their own preference for everyone else. */
function leadTimes(
  appointment: { reminderMinutes: number[]; remindersSetBy: string | null },
  recipient: ReminderRecipient,
): number[] {
  return recipient.userId === appointment.remindersSetBy
    ? appointment.reminderMinutes
    : [...recipient.preferences.appointmentReminderMinutes];
}

/**
 * Works out the sends of one of the Household's Appointments again, or every one, for everyone in it, after it's added
 * or changed or someone's lead times change: one per Reminder each person has of it, none once it's cancelled or done.
 * A pending send it no longer makes is dropped, for everyone, whoever made the change; a sent one is kept, so it isn't
 * sent twice. A send already due when it's saved is left out, as the time to remind of it has passed. Deleting an
 * Appointment deletes its sends with it.
 */
export async function scheduleAppointmentReminders(db: Writer, householdId: string, which: string | "all") {
  const appointments = await db
    .select({
      id: schema.appointment.id,
      createdAt: schema.appointment.createdAt,
      startsAt: schema.appointment.startsAt,
      reminderMinutes: schema.appointment.reminderMinutes,
      remindersSetBy: schema.appointment.remindersSetBy,
      cancelledAt: schema.appointment.cancelledAt,
      doneAt: schema.appointment.doneAt,
    })
    .from(schema.appointment)
    .where(
      and(eq(schema.appointment.householdId, householdId), which === "all" ? undefined : eq(schema.appointment.id, which)),
    );
  await scheduleSends(db, householdId, {
    column: "appointmentId",
    records: appointments,
    sendsFor: (appointment, person) =>
      appointment.cancelledAt !== null || appointment.doneAt !== null
        ? []
        : appointmentReminderSends({ ...appointment, reminderMinutes: leadTimes(appointment, person) }),
    catchesUp: false,
    keepsDue: () => false,
    movesDue: false,
    passesOverDueBeforeJoining: true,
  });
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
      remindersSetBy: schema.appointment.remindersSetBy,
      cancelledAt: schema.appointment.cancelledAt,
      doneAt: schema.appointment.doneAt,
      householdId: schema.appointment.householdId,
    })
    .from(schema.appointment)
    .where(inArray(schema.appointment.id, ids));
}

type RemindedAppointment = Awaited<ReturnType<typeof remindedAppointments>>[number];

/**
 * What the send `deliveryKey` of `appointment` says to `recipient`, in their time zone, or undefined once it no longer
 * sends it to them: it was cancelled, marked done, or moved, its Reminder was removed, or they've left its Household,
 * since the send was due.
 */
function appointmentReminderText(
  appointment: RemindedAppointment,
  recipient: ReminderRecipient | undefined,
  deliveryKey: string,
): ReminderText | undefined {
  if (recipient === undefined || appointment.cancelledAt !== null || appointment.doneAt !== null) return undefined;
  const sends = appointmentReminderSends({ ...appointment, reminderMinutes: leadTimes(appointment, recipient) });
  if (!sends.some((send) => send.deliveryKey === deliveryKey)) return undefined;
  // Postgres gives the time as "HH:MM:SS"; Appointments are to the minute.
  return appointmentReminder({ ...appointment, time: appointment.time.slice(0, 5) }, recipient.preferences.timeZone);
}

/** Appointments, as a Reminder Source. */
export const appointmentReminderSource: ReminderSource = {
  column: "appointmentId",
  kind: "Appointment",
  emailsOn: (preferences) => withDefaults(preferences).appointmentReminderEmails,
  load: async (db, ids) => {
    const appointments = await remindedAppointments(db, ids);
    const recipients = new Map<string, ReminderRecipient[]>();
    for (const householdId of new Set(appointments.map((appointment) => appointment.householdId))) {
      recipients.set(householdId, await reminderRecipients(db, householdId));
    }
    return new Map(
      appointments.map((appointment) => [
        appointment.id,
        {
          link: `/appointments#appointment-${appointment.id}`,
          text: (deliveryKey, userId) =>
            appointmentReminderText(
              appointment,
              recipients.get(appointment.householdId)?.find((recipient) => recipient.userId === userId),
              deliveryKey,
            ),
        },
      ]),
    );
  },
};

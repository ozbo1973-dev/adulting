import { schema } from "@adulting/database";
import { appointmentReminderSends } from "@adulting/shared";
import { listAppointments } from "../appointments";
import { listReminders, sweepReminders, updateReminder } from "../reminders";
import type { SeedPart } from ".";

/**
 * The demo user's Reminders: one for each of their past Appointments, the earlier one read. Their sends had passed
 * by the time the seed added the Appointments, so none was scheduled; they're added here as if they had been, and
 * the sweep sends them, as it would catch up on sends missed. Their emails go nowhere: the demo user's address isn't
 * real, and the seed must never reach Resend.
 */
export const seedReminders: SeedPart = async ({ db, userId }) => {
  const past = await listAppointments(db, userId, { when: "past" });
  const sends = past
    // Those scheduleAppointmentReminders would remind of.
    .filter((appointment) => !appointment.cancelled && !appointment.done)
    .flatMap((appointment) =>
      appointmentReminderSends({ ...appointment, startsAt: new Date(appointment.startsAt) }).map((send) => ({
        userId,
        appointmentId: appointment.id,
        ...send,
      })),
    );
  if (sends.length > 0) await db.insert(schema.reminderDelivery).values(sends);
  // Taken as sent, so no later sweep emails the demo user either.
  await sweepReminders(db, { sendEmail: async () => "sent", appUrl: "http://localhost:3000" });
  const [, ...earlier] = await listReminders(db, userId);
  for (const reminder of earlier) await updateReminder(db, userId, reminder.id, { read: true });
};

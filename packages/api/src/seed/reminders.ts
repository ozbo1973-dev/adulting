import { schema } from "@adulting/database";
import { appointmentReminderSends } from "@adulting/shared";
import { and, desc, eq, like } from "drizzle-orm";
import { listAppointments } from "../appointments";
import { listReminders, sweepReminders, updateReminder } from "../reminders";
import type { SeedPart } from ".";

/**
 * The demo user's Reminders: one for each of their past Appointments, and those of their Maintenance Items already
 * Due Soon or Overdue and their Due Dates within their days or Overdue, scheduled as the seed added them; all but the latest
 * Appointment's read. The Appointments'
 * sends had passed by the time the seed added them, so none was scheduled; they're added here as if they had been,
 * and the sweep sends them, as it would catch up on sends missed. The emails go nowhere: the demo user's address
 * isn't real, and the seed must never reach Resend.
 */
export const seedReminders: SeedPart = async ({ db, userId, householdId }) => {
  const caller = { userId, householdId };
  const past = await listAppointments(db, caller, { when: "past" });
  const sends = past
    // Those scheduleAppointmentReminders would remind of.
    .filter((appointment) => !appointment.cancelled && !appointment.done)
    .flatMap((appointment) =>
      appointmentReminderSends({ ...appointment, startsAt: new Date(appointment.startsAt) }).map((send) => ({
        userId,
        householdId,
        appointmentId: appointment.id,
        ...send,
      })),
    );
  if (sends.length > 0) await db.insert(schema.reminderDelivery).values(sends);
  // Taken as sent, so no later sweep emails the demo user either.
  await sweepReminders(db, { sendEmail: async () => "sent", appUrl: "http://localhost:3000" });
  // The latest Appointment's stays unread: the items' and Due Dates' are sent as the seed adds them, so they tie on when.
  const [latest] = await db
    .select({ id: schema.reminder.id })
    .from(schema.reminder)
    .where(and(eq(schema.reminder.userId, userId), like(schema.reminder.deliveryKey, "appointment:%")))
    .orderBy(desc(schema.reminder.seq))
    .limit(1);
  for (const reminder of await listReminders(db, userId)) {
    if (reminder.id !== latest?.id) await updateReminder(db, userId, reminder.id, { read: true });
  }
};

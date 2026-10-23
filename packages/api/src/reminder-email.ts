// Reminders by email: when one is sent, what it says, and the key that keeps it to one email.

import type { Email, SendEmailOptions } from "./email";

const HOUR = 60 * 60_000;

/**
 * How late a Reminder can be and still be emailed. Past it (e.g. a sweep catching up after an outage) the email is
 * skipped and only the in-app Reminder is created. It's also how long Resend keeps an idempotency key, so a send is
 * never retried once Resend could have forgotten it.
 */
const EMAIL_LATE_LIMIT = 24 * HOUR;

/** The Resend idempotency key of a Reminder's email: its delivery key, so however often it's retried, it's one email. */
export function reminderEmailIdempotencyKey(deliveryKey: string) {
  return `reminder-email/${deliveryKey}`;
}

/** Whether a Reminder due at `sendAt` is too late at `now` to email: more than 24 hours late. */
export function isTooLateToEmail(sendAt: Date, now: Date) {
  return now.getTime() - sendAt.getTime() > EMAIL_LATE_LIMIT;
}

/** Sends Reminder emails: through Resend, keyed so a retry is harmless, with links into the app at `appUrl`. */
export type ReminderMailer = {
  sendEmail: (email: Email, options: Required<SendEmailOptions>) => Promise<void>;
  /** The app's origin, e.g. "https://adulting.example". */
  appUrl: string;
};

/** A Reminder's email: its text, a link to the record it reminds of, and where to turn these emails off. */
export function reminderEmail(
  { to, title, body, appointmentId }: { to: string; title: string; body: string; appointmentId: string },
  appUrl: string,
): Email {
  return {
    to,
    subject: `Reminder: ${title}`,
    text: [
      title,
      body,
      "",
      `See it in Adulting: ${appUrl}/appointments#appointment-${appointmentId}`,
      "",
      `Appointment reminder emails can be turned off in Settings: ${appUrl}/settings`,
    ].join("\n"),
  };
}

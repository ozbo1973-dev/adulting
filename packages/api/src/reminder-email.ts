import { createEmailSender, type Email, type SendEmailOptions } from "./email";

const HOUR = 60 * 60_000;

/**
 * How late a Reminder can be and still be emailed. Past it (e.g. a sweep catching up after an outage) the email is
 * skipped and only the in-app Reminder is created. It's also how long Resend keeps an idempotency key, so a send is
 * never retried once Resend could have forgotten it.
 */
const EMAIL_LATE_LIMIT = 24 * HOUR;

/** However often a Reminder's email is retried, it's one email to each person. */
export function reminderEmailIdempotencyKey(deliveryKey: string, userId: string) {
  return `reminder-email/${userId}/${deliveryKey}`;
}

export function isTooLateToEmail(sendAt: Date, now: Date) {
  return now.getTime() - sendAt.getTime() > EMAIL_LATE_LIMIT;
}

export type ReminderMailer = {
  /** `printed` where Resend isn't configured, so a printed email isn't taken as sent. */
  sendEmail: (email: Email, options: Required<SendEmailOptions>) => Promise<"sent" | "printed">;
  /** The app's origin, e.g. "https://adulting.example". */
  appUrl: string;
};

/** Without a Resend key each email is printed instead, as auth emails are, and left to send once a key is set. */
export function createReminderMailer({
  resendApiKey,
  from,
  appUrl,
}: {
  resendApiKey?: string;
  from: string;
  appUrl: string;
}): ReminderMailer {
  const send = createEmailSender({ resendApiKey, from });
  return {
    appUrl,
    sendEmail: async (email, options) => {
      await send(email, options);
      return resendApiKey ? "sent" : "printed";
    },
  };
}

/** `link` is a path in the app, to the record the Reminder is about. */
export function reminderEmail(
  { to, title, body, link, kind }: { to: string; title: string; body: string; link: string; kind: string },
  appUrl: string,
): Email {
  return {
    to,
    subject: `Reminder: ${title}`,
    text: [
      title,
      body,
      "",
      `See it in Adulting: ${appUrl}${link}`,
      "",
      `${kind} reminder emails can be turned off in Settings: ${appUrl}/settings`,
    ].join("\n"),
  };
}

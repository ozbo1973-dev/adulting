import { Resend } from "resend";

export type Email = { to: string; subject: string; text: string };

/** `idempotencyKey`: Resend sends at most one email per key in 24 hours, so a retry with the same one is harmless. */
export type SendEmailOptions = { idempotencyKey?: string };

export type SendEmail = (email: Email, options?: SendEmailOptions) => Promise<void>;

/** What emailing people about the app takes: the sender, and the app's origin for links into it. */
export type AppMailer = { sendEmail: SendEmail; appUrl: string };

/**
 * Sends each of `emails` about an act already made, once its transaction has committed. A failure is logged as
 * couldn't email `about`, and never fails the act, which stands either way.
 */
export async function sendNotices(mail: AppMailer, emails: Email[], about: string) {
  for (const email of emails) {
    try {
      await mail.sendEmail(email);
    } catch (error) {
      console.error(`Couldn't email ${about}`, error);
    }
  }
}

/** Sends through Resend when an API key is set; otherwise logs the email so local links can be followed. */
export function createEmailSender({ resendApiKey, from }: { resendApiKey?: string; from: string }): SendEmail {
  if (!resendApiKey) {
    return async (email) => {
      console.info(`[email] to ${email.to}: ${email.subject}\n${email.text}`);
    };
  }
  const resend = new Resend(resendApiKey);
  return async (email, options) => {
    const { error } = await resend.emails.send({ from, ...email }, options);
    if (error) throw new Error(`Resend failed to send "${email.subject}": ${error.name}`);
  };
}

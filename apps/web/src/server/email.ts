import "server-only";
import { createEmailSender, createReminderMailer, type InviteMail, type ReminderMailer } from "@adulting/api";
import { getServerEnv } from "./env";

/** Sends through Resend once RESEND_API_KEY is set; otherwise prints each email to the server's console. */
export function emailSender() {
  const env = getServerEnv();
  // EMAIL_FROM is guaranteed by the env schema whenever a Resend key is set.
  return createEmailSender({ resendApiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM ?? "" });
}

/** What Household invites are emailed with, linking back to the app at BETTER_AUTH_URL. */
export function getInviteMail(): InviteMail {
  return { sendEmail: emailSender(), appUrl: getServerEnv().BETTER_AUTH_URL };
}

/** What the reminder sweep emails Reminders with, linking back to the app at BETTER_AUTH_URL. */
export function getReminderMailer(): ReminderMailer {
  const env = getServerEnv();
  return createReminderMailer({ resendApiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM ?? "", appUrl: env.BETTER_AUTH_URL });
}

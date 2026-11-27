// `pnpm reminders:sweep`: runs the reminder sweep once, as QStash does every 15 minutes in production, so Reminders
// can be sent in local dev. It's safe anywhere: a sweep only sends what's due, and never sends one twice.
// Without a RESEND_API_KEY, the emails are printed here instead, and each sweep prints them again until a key is set
// or they are more than a day late.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { closeDb, createDb } from "@adulting/database";
import { counted } from "@adulting/shared";
import { sweepEnvSchema } from "@adulting/validation";
import { createReminderMailer } from "./reminder-email";
import { sweepReminders } from "./reminders";

// The single .env lives at the repo root; variables already set in the shell win.
const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = sweepEnvSchema.parse(process.env);
const db = createDb(env.DATABASE_URL);
const { sent, emailed } = await sweepReminders(
  db,
  // EMAIL_FROM is guaranteed by the env schema whenever a Resend key is set.
  createReminderMailer({ resendApiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM ?? "", appUrl: env.BETTER_AUTH_URL }),
);

console.info(`Sent ${counted(sent, "Reminder")}, emailed ${emailed}.`);
// postgres-js holds its connections open until closed. Closing them lets the script end by itself: on Windows,
// process.exit after printing an email through a pipe crashed Node with a libuv assertion.
await closeDb(db);

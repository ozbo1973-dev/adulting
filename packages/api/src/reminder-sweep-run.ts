// `pnpm reminders:sweep`: runs the reminder sweep once, as QStash does every 15 minutes in production, so Reminders
// can be sent in local dev. It's safe anywhere: a sweep only sends what's due, and never sends one twice.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createDb } from "@adulting/database";
import { sweepEnvSchema } from "@adulting/validation";
import { sweepReminders } from "./reminders";

// The single .env lives at the repo root; variables already set in the shell win.
const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = sweepEnvSchema.parse(process.env);
const { sent } = await sweepReminders(createDb(env.DATABASE_URL));

console.info(`Sent ${sent} Reminder${sent === 1 ? "" : "s"}.`);
// postgres-js holds its connections open; the sweep is done with them.
process.exit(0);

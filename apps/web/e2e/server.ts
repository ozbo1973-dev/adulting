import { execSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createEmailVerificationToken } from "better-auth/api";
import postgres from "postgres";

// What a journey needs from the server's side: its database, its auth secret and its reminder sweep. The single .env
// lives at the repo root, as for the app; variables already set, as in CI, win.
const root = fileURLToPath(new URL("../../..", import.meta.url));
if (existsSync(`${root}/.env`)) process.loadEnvFile(`${root}/.env`);

function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set, in the repo root's .env or the environment`);
  return value;
}

/**
 * The link the verification email sends `email`. Without a Resend key the app only prints its emails, so the test
 * signs the same token Better Auth does instead of reading one.
 */
export async function verificationLink(email: string, callbackURL = "/") {
  const token = await createEmailVerificationToken(env("BETTER_AUTH_SECRET"), email);
  return `/api/auth/verify-email?token=${token}&callbackURL=${encodeURIComponent(callbackURL)}`;
}

/**
 * A working link for the pending invite to `email`. Only an invite's hash is kept and the app only prints its emails,
 * so the test gives the invite a token of its own.
 */
export async function inviteLink(email: string) {
  const token = randomBytes(32).toString("base64url");
  const sql = postgres(env("DATABASE_URL"), { onnotice: () => {} });
  try {
    const hash = createHash("sha256").update(token).digest("hex");
    const updated = await sql`
      update household_invite set token_hash = ${hash}
      where email = ${email} and accepted_at is null and cancelled_at is null`;
    if (updated.count !== 1) throw new Error(`no pending invite for ${email}`);
  } finally {
    await sql.end();
  }
  return `/invite/${token}`;
}

/**
 * Brings the pending Reminders of the user's Appointment titled `title` forward to now, as though their time had
 * come, so a sweep sends them without the test waiting for it.
 */
export async function bringAppointmentRemindersDue(email: string, title: string) {
  const sql = postgres(env("DATABASE_URL"), { onnotice: () => {} });
  try {
    const moved = await sql`
      update reminder_delivery set send_at = now()
      where sent_at is null and appointment_id in (
        select appointment.id from appointment
        join household_member on household_member.household_id = appointment.household_id
        join "user" on "user".id = household_member.user_id
        where "user".email = ${email} and appointment.title = ${title}
      )`;
    if (moved.count === 0) throw new Error(`no pending Reminders for "${title}"`);
  } finally {
    await sql.end();
  }
}

/** Runs the reminder sweep once, as QStash does every 15 minutes in production. */
export function runReminderSweep() {
  execSync("pnpm reminders:sweep", { cwd: root, stdio: "inherit" });
}

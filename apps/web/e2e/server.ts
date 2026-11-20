import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createAdministrator, createAuth, type Auth } from "@adulting/api";
import { hashOfInviteToken, newInviteToken } from "@adulting/api/invite-token";
import { closeDb, createDb, type Database } from "@adulting/database";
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
  const token = newInviteToken();
  const sql = postgres(env("DATABASE_URL"), { onnotice: () => {} });
  try {
    const updated = await sql`
      update household_invite set token_hash = ${hashOfInviteToken(token)}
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

/** The password every throwaway user and Administrator made here signs in with. */
export const TEST_PASSWORD = "correct horse battery staple";

/** Better Auth on the test's database, for what a journey sets up without the pages; closed once `work` is done. */
async function withAuth<T>(work: (auth: Auth, db: Database) => Promise<T>) {
  const db = createDb(env("DATABASE_URL"));
  try {
    const auth = createAuth({ db, secret: env("BETTER_AUTH_SECRET"), baseURL: "http://localhost:3000", sendEmail: async () => {} });
    return await work(auth, db);
  } finally {
    await closeDb(db);
  }
}

/** Signs up a throwaway user with a verified email, in a Household of their own as its Owner, as sign-up from the page does. */
export async function createUser(name: string, email: string) {
  await withAuth(async (auth) => {
    await auth.api.signUpEmail({ body: { name, email, password: TEST_PASSWORD } });
  });
  const sql = postgres(env("DATABASE_URL"), { onnotice: () => {} });
  try {
    await sql`update "user" set email_verified = true where email = ${email}`;
  } finally {
    await sql.end();
  }
}

/** Makes `partnerEmail` a Partner in `ownerEmail`'s Household, as accepting an invite does, deleting the one they had. */
export async function joinHousehold(ownerEmail: string, partnerEmail: string) {
  const sql = postgres(env("DATABASE_URL"), { onnotice: () => {} });
  try {
    await sql.begin(async (tx) => {
      const [owner] = await tx`
        select household_member.household_id from household_member join "user" on "user".id = household_member.user_id
        where "user".email = ${ownerEmail}`;
      const [partner] = await tx`
        select household_member.user_id, household_member.household_id from household_member
        join "user" on "user".id = household_member.user_id where "user".email = ${partnerEmail}`;
      if (!owner || !partner) throw new Error(`${ownerEmail} or ${partnerEmail} isn't in a Household`);
      await tx`
        update household_member set household_id = ${owner.household_id}, role = 'partner', joined_at = now(), created_at = now()
        where user_id = ${partner.user_id}`;
      await tx`delete from household where id = ${partner.household_id}`;
    });
  } finally {
    await sql.end();
  }
}

/** Creates an Administrator as the developer script does (`pnpm admin:create`), without TOTP until they set it up. */
export async function createTestAdministrator(name: string, email: string) {
  await withAuth((auth) => createAdministrator(auth, { name, email, password: TEST_PASSWORD }));
}

/** The code an authenticator app given `setupKey` (as the TOTP setup page shows it, in groups) shows right now. */
export async function totpCode(setupKey: string) {
  const secret = fromBase32(setupKey.replace(/\s/g, ""));
  return withAuth(async (auth) => (await auth.api.generateTOTP({ body: { secret } })).code);
}

/** Decodes the RFC 4648 base32 a TOTP setup key is written in, as an authenticator app does. */
function fromBase32(encoded: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of encoded.replace(/=+$/, "")) bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  const bytes = bits.match(/.{8}/g) ?? [];
  return String.fromCharCode(...bytes.map((byte) => parseInt(byte, 2)));
}

/**
 * Forgets the requests Better Auth has counted toward its rate limits (3 sign-ins, or 3 TOTP checks, in 10 seconds),
 * so a journey signing several people in isn't refused partway.
 */
export async function clearRateLimits() {
  const sql = postgres(env("DATABASE_URL"), { onnotice: () => {} });
  try {
    await sql`delete from rate_limit`;
  } finally {
    await sql.end();
  }
}

/** Runs the reminder sweep once, as QStash does every 15 minutes in production. */
export function runReminderSweep() {
  execSync("pnpm reminders:sweep", { cwd: root, stdio: "inherit" });
}

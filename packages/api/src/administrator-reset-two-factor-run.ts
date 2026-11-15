// `pnpm admin:reset-2fa <email>`: resets an Administrator's 2FA, for when there's no other Administrator to do it from
// the Administrators page. They're signed out, and set up TOTP again at their next sign-in. Runs against DATABASE_URL,
// local or not. Not in the Action log: nobody signed in did it.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createDb } from "@adulting/database";
import { seedEnvSchema } from "@adulting/validation";
import { resetAdministratorTwoFactorByEmail } from "./administrator-two-factor-reset";

// The single .env lives at the repo root; variables already set in the shell win.
const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const [email] = process.argv.slice(2);
if (!email) {
  console.error("Usage: pnpm admin:reset-2fa <email>");
  process.exit(1);
}

const env = seedEnvSchema.parse(process.env);
const administrator = await resetAdministratorTwoFactorByEmail(createDb(env.DATABASE_URL), email);
if (!administrator) {
  console.error(`${email} isn't an Administrator's email.`);
  process.exit(1);
}

console.info(`Reset ${administrator.email}'s 2FA. They set up TOTP again when they next sign in with their password.`);
// postgres-js holds its connections open; the script is done with them.
process.exit(0);

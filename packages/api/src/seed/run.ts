// `pnpm db:seed [--allow-remote]`: resets the dev demo user and its data. Never part of a deploy.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createDb } from "@adulting/database";
import { seedEnvSchema } from "@adulting/validation";
import { DEMO_USER, seed } from ".";
import { assertLocalDatabase } from "./guard";

// The single .env lives at the repo root; variables already set in the shell win.
const envFile = fileURLToPath(new URL("../../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = seedEnvSchema.parse(process.env);
assertLocalDatabase(env.DATABASE_URL, { allowRemote: process.argv.includes("--allow-remote") });

const now = new Date();
const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

await seed({ db: createDb(env.DATABASE_URL), secret: env.BETTER_AUTH_SECRET, today });

console.info(`Seeded the demo user. Sign in with:\n  email:    ${DEMO_USER.email}\n  password: ${DEMO_USER.password}`);
// postgres-js holds its connections open; the seed is done with them.
process.exit(0);

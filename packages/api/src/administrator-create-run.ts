// `pnpm admin:create <email> <name>`: creates an Administrator, who signs in with that email and the password asked for.
// The password is read from ADMINISTRATOR_PASSWORD when set, else asked for. Runs against DATABASE_URL, local or not:
// it's how the first Administrator of a deployment is made.
import { existsSync } from "node:fs";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { createDb } from "@adulting/database";
import { seedEnvSchema } from "@adulting/validation";
import { createAdministrator } from "./administrators";
import { createAuth } from "./auth";

// The single .env lives at the repo root; variables already set in the shell win.
const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const [email, ...nameParts] = process.argv.slice(2);
const name = nameParts.join(" ");
if (!email || !name) {
  console.error("Usage: pnpm admin:create <email> <name>");
  process.exit(1);
}

const env = seedEnvSchema.parse(process.env);
const password = process.env.ADMINISTRATOR_PASSWORD ?? (await askFor("Password: "));

const db = createDb(env.DATABASE_URL);
// The Administrator's email is taken as verified, so nothing is sent.
const auth = createAuth({
  db,
  secret: env.BETTER_AUTH_SECRET,
  baseURL: "http://localhost:3000",
  sendEmail: async () => {},
});
// Refused, e.g. for an email a user already has, it says why and creates nobody.
const administrator = await createAdministrator(auth, { name, email, password }).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

console.info(`Created the Administrator ${administrator.email}. They sign in with that email and the password given.`);
// postgres-js holds its connections open; the script is done with them.
process.exit(0);

async function askFor(question: string) {
  const prompt = createInterface({ input: stdin, output: stdout });
  try {
    return await prompt.question(question);
  } finally {
    prompt.close();
  }
}

import { databaseEnvSchema } from "@adulting/validation";
import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

// Scripts run from this package; the single .env lives at the repo root.
config({ path: "../../.env", quiet: true });

const { DATABASE_URL } = databaseEnvSchema.parse(process.env);

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./migrations",
  dbCredentials: { url: DATABASE_URL },
});

import { migrationEnvSchema } from "@adulting/validation";
import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

// Scripts run from this package; the single .env lives at the repo root.
config({ path: "../../.env", quiet: true });

const { migrationUrl } = migrationEnvSchema.parse(process.env);

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./migrations",
  dbCredentials: { url: migrationUrl },
});

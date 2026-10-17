// Vitest global setup: migrates one PGlite database before any test runs and saves its data directory,
// which every test database then loads. Migrating takes seconds; each worker doing it at once, on a busy
// machine, held up the first test in every file past the test timeout.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { TestProject } from "vitest/node";
import * as schema from "./schema";

const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

export default async function setup(project: TestProject) {
  const client = new PGlite();
  await migrate(drizzle(client, { schema }), { migrationsFolder });
  const dataDir = await client.dumpDataDir("none");
  await client.close();

  const folder = await mkdtemp(join(tmpdir(), "adulting-test-db-"));
  const file = join(folder, "migrated.tar");
  await writeFile(file, Buffer.from(await dataDir.arrayBuffer()));
  project.provide("migratedDataDir", file);

  return () => rm(folder, { recursive: true, force: true });
}

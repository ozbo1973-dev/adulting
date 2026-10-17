import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Database } from "./client";
import * as schema from "./schema";

const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

// Migrating takes seconds; loading an already-migrated data directory takes well under one.
let migratedDataDir: Promise<Blob> | undefined;

async function dumpMigratedDataDir(): Promise<Blob> {
  const client = new PGlite();
  await migrate(drizzle(client, { schema }), { migrationsFolder });
  const dataDir = await client.dumpDataDir("none");
  await client.close();
  return dataDir;
}

/** A fresh in-memory Postgres with every migration applied. */
export async function createTestDb(): Promise<Database> {
  migratedDataDir ??= dumpMigratedDataDir();
  return drizzle(new PGlite({ loadDataDir: await migratedDataDir }), { schema });
}

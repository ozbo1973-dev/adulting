import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { inject, onTestFinished } from "vitest";
import type { Database } from "./client";
import * as schema from "./schema";

declare module "vitest" {
  export interface ProvidedContext {
    /** A file holding the data directory of a PGlite database with every migration applied. */
    migratedDataDir: string;
  }
}

// The global setup migrated a database once; loading its data directory takes well under a second.
let migratedDataDir: Promise<Blob> | undefined;

/**
 * A fresh in-memory Postgres with every migration applied, for the test that calls it. It is closed when
 * that test finishes: each holds its own WebAssembly memory, and a run that kept them all open ran out.
 */
export async function createTestDb(): Promise<Database> {
  migratedDataDir ??= readFile(inject("migratedDataDir")).then((bytes) => new Blob([bytes]));
  const client = new PGlite({ loadDataDir: await migratedDataDir });
  onTestFinished(() => client.close());
  return drizzle(client, { schema });
}

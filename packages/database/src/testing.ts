import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, inject, onTestFinished } from "vitest";
import type { Database } from "./client";
import * as schema from "./schema";

declare module "vitest" {
  export interface ProvidedContext {
    /** A file holding the data directory of a PGlite database with every migration applied. */
    migratedDataDir: string;
  }
}

// The global setup migrated a database once; every database here starts from its data directory.
let migratedDataDir: Promise<Blob> | undefined;

// Booting a PGlite takes about half a second, a test's whole budget, so a test file boots one per database
// it needs at once (usually one), hands it from test to test, and empties it in between, which takes milliseconds.
const idle: PGlite[] = [];
const booted: PGlite[] = [];

// Each holds its own WebAssembly memory, and a run that kept every file's open ran out, so they close with the file.
afterAll(async () => {
  await Promise.all(booted.splice(0).map((client) => client.close()));
  idle.length = 0;
});

/** Empties every table and restarts every sequence, leaving the migrated schema as the global setup made it. */
async function emptied(client: PGlite) {
  const { rows } = await client.query<{ statement: string }>(
    `select string_agg(format('DELETE FROM public.%I;', tablename), ' ') as statement from pg_tables where schemaname = 'public'
     union all
     select string_agg(format('ALTER SEQUENCE public.%I RESTART;', sequencename), ' ') from pg_sequences where schemaname = 'public'`,
  );
  // Replica mode skips foreign key checks, so the tables can be emptied in any order.
  await client.exec(
    `SET session_replication_role = replica; ${rows.map((row) => row.statement ?? "").join(" ")} SET session_replication_role = DEFAULT;`,
  );
  return client;
}

async function booting() {
  migratedDataDir ??= readFile(inject("migratedDataDir")).then((bytes) => new Blob([bytes]));
  const client = new PGlite({ loadDataDir: await migratedDataDir });
  booted.push(client);
  return client;
}

/**
 * An empty Postgres with every migration applied, for the test that calls it alone. Once that test finishes,
 * the next test to call this may be handed the same database, emptied.
 */
export async function createTestDb(): Promise<Database> {
  const reused = idle.pop();
  const client = reused ? await emptied(reused) : await booting();
  onTestFinished(() => {
    idle.push(client);
  });
  return drizzle(client, { schema });
}

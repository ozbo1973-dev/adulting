import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import * as schema from "./schema";

/** Any Drizzle Postgres database over Adulting's schema: postgres-js in the app, PGlite in tests. */
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

const clients = new WeakMap<Database, Sql>();

export function createDb(databaseUrl: string): Database {
  const client = postgres(databaseUrl);
  const db = drizzle(client, { schema });
  clients.set(db, client);
  return db;
}

/** Closes the connections of a database from `createDb`, so a script ends by itself once its work is done. */
export async function closeDb(db: Database) {
  await clients.get(db)?.end();
}

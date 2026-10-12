import "server-only";
import { createDb, type Database } from "@adulting/database";
import { getServerEnv } from "./env";

let db: Database | undefined;

export function getDb(): Database {
  db ??= createDb(getServerEnv().DATABASE_URL);
  return db;
}

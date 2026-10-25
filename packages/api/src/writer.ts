import type { Database } from "@adulting/database";

/** The database, or a transaction in it. */
export type Writer = Database | Parameters<Parameters<Database["transaction"]>[0]>[0];

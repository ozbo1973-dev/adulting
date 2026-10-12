import { sql } from "drizzle-orm";
import { Hono } from "hono";
import type { AppDeps } from "../app";

export function healthRoutes({ getDb }: AppDeps) {
  return new Hono().get("/", async (c) => {
    try {
      await getDb().execute(sql`select 1`);
    } catch (error) {
      // Driver errors can carry connection strings, so log only their name and code.
      const { name, code } = (error ?? {}) as { name?: string; code?: string };
      console.error("Health check: database unreachable", { name, code });
      return c.json({ status: "error", database: "unreachable" } as const, 503);
    }
    return c.json({ status: "ok", database: "ok" } as const, 200);
  });
}

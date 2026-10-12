import type { Database } from "@adulting/database";
import { Hono } from "hono";
import { healthRoutes } from "./routes/health";

export type AppDeps = {
  /** Resolved per request so the database is only connected once it is needed. */
  getDb: () => Database;
};

export function createApp(deps: AppDeps) {
  return new Hono().basePath("/api/v1").route("/health", healthRoutes(deps));
}

export type AppType = ReturnType<typeof createApp>;

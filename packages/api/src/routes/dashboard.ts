import { Hono } from "hono";
import type { AppDeps } from "../app";
import { getDashboard } from "../dashboard";
import { callerOf, type SessionEnv } from "../middleware/require-session";

/** The signed-in user's dashboard: finances, Vehicles needing attention, upcoming Appointments and unread Reminders. */
export function dashboardRoutes({ getDb }: AppDeps) {
  return new Hono<SessionEnv>().get("/", async (c) => {
    return c.json(await getDashboard(getDb(), callerOf(c)), 200);
  });
}

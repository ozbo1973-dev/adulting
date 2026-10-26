import { defaultCalendarSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { listCalendarConnections, setDefaultCalendar } from "../google-calendar";
import { jsonBody } from "../json-body";
import type { SessionEnv } from "../middleware/require-session";

/**
 * The signed-in user's Google calendar connections and default calendar. Connecting goes through Better
 * Auth (`/api/auth/link-social` with the calendar scopes). While Google Calendar is switched off these
 * answer 404, as if they didn't exist.
 */
export function calendarsRoutes({ getDb, getAuth, isGoogleCalendarEnabled }: AppDeps) {
  return new Hono<SessionEnv>()
    .use(async (c, next) => {
      if (!isGoogleCalendarEnabled?.()) return c.json({ error: "not_found" } as const, 404);
      await next();
    })
    .get("/", async (c) => {
      return c.json(await listCalendarConnections(getDb(), getAuth(), c.get("user").id), 200);
    })
    .put("/default", jsonBody(defaultCalendarSchema), async (c) => {
      const choice = c.req.valid("json");
      if (!(await setDefaultCalendar(getDb(), getAuth(), c.get("user").id, choice))) {
        return c.json({ error: "calendar_not_owned" } as const, 400);
      }
      return c.json(choice, 200);
    });
}

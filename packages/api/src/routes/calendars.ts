import { defaultCalendarSchema } from "@adulting/validation";
import { Hono } from "hono";
import type { AppDeps } from "../app";
import { calendarSwitchesOf, enabledCalendarProviders, listCalendarConnections, setDefaultCalendar } from "../calendar-connections";
import { jsonBody } from "../contract-params";
import type { SessionEnv } from "../middleware/require-session";

/**
 * The signed-in user's calendar connections, on the providers switched on, and default calendar. Connecting goes
 * through Better Auth (`/api/auth/link-social` with a provider's calendar scopes). While every provider's calendars
 * are switched off these answer 404, as if they didn't exist.
 */
export function calendarsRoutes(deps: AppDeps) {
  const { getDb, getAuth } = deps;
  return new Hono<SessionEnv>()
    .use(async (c, next) => {
      if (enabledCalendarProviders(calendarSwitchesOf(deps)).length === 0) return c.json({ error: "not_found" } as const, 404);
      await next();
    })
    .get("/", async (c) => {
      return c.json(await listCalendarConnections(getDb(), getAuth(), c.get("user").id, calendarSwitchesOf(deps)), 200);
    })
    .put("/default", jsonBody(defaultCalendarSchema), async (c) => {
      const choice = c.req.valid("json");
      if (!(await setDefaultCalendar(getDb(), getAuth(), c.get("user").id, choice, calendarSwitchesOf(deps)))) {
        return c.json(
          {
            error: "calendar_not_owned",
            message: "Couldn't save that calendar. Choose one you own and try again.",
          } as const,
          400,
        );
      }
      return c.json(choice, 200);
    });
}

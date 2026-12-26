import { Hono } from "hono";
import type { AppDeps } from "../app";
import { calendarSwitchesOf } from "../calendar-connections";
import { listSignInMethods } from "../connected-accounts";
import type { SessionEnv } from "../middleware/require-session";

/** Linking and unlinking go through Better Auth (`/api/auth/link-social`, `/unlink-account`). */
export function connectedAccountsRoutes(deps: AppDeps) {
  const { getDb, getAuth } = deps;
  return new Hono<SessionEnv>().get("/", async (c) => {
    const methods = await listSignInMethods(
      getDb(),
      getAuth().options.secret,
      c.get("user").id,
      calendarSwitchesOf(deps),
    );
    return c.json(methods, 200);
  });
}

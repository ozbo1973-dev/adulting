import { Hono } from "hono";
import type { AppDeps } from "../app";
import { listSignInMethods } from "../connected-accounts";
import type { SessionEnv } from "../middleware/require-session";

/** Lists sign-in methods; linking and unlinking go through Better Auth (`/api/auth/link-social`, `/unlink-account`). */
export function connectedAccountsRoutes({ getDb, getAuth, isGoogleCalendarEnabled }: AppDeps) {
  return new Hono<SessionEnv>().get("/", async (c) => {
    const methods = await listSignInMethods(getDb(), getAuth().options.secret, c.get("user").id, {
      googleCalendarEnabled: isGoogleCalendarEnabled?.() ?? false,
    });
    return c.json(methods, 200);
  });
}

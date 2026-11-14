import type { Database } from "@adulting/database";
import { createMiddleware } from "hono/factory";
import type { Auth, AuthSession } from "../auth";
import { callerFor, type Caller } from "../households";

export type SessionEnv = {
  Variables: { user: AuthSession["user"]; session: AuthSession["session"]; caller: Caller };
};

/**
 * The security boundary for private routes: rejects any request without a valid session, and resolves who's asking
 * (the user, their Household and their role in it) once, as the `caller` the handlers behind it pass on.
 */
export function requireSession(getAuth: () => Auth, getDb: () => Database) {
  return createMiddleware<SessionEnv>(async (c, next) => {
    const result = await getAuth().api.getSession({ headers: c.req.raw.headers });
    if (!result) return c.json({ error: "unauthorized" } as const, 401);
    c.set("user", result.user);
    c.set("session", result.session);
    c.set("caller", await callerFor(getDb(), result.user));
    await next();
  });
}

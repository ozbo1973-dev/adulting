import type { Database } from "@adulting/database";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { Auth, AuthSession } from "../auth";
import { ensureHousehold, type Actor, type CallersHousehold } from "../households";

export type SessionEnv = {
  Variables: { user: AuthSession["user"]; session: AuthSession["session"]; household: CallersHousehold };
};

/** Who a request behind `requireSession` acts as. */
export function actorOf(c: Pick<Context<SessionEnv>, "get">): Actor {
  return { userId: c.get("user").id, householdId: c.get("household").id };
}

/**
 * The security boundary for private routes: rejects any request without a valid session, and resolves the caller's
 * Household for the handlers behind it.
 */
export function requireSession(getAuth: () => Auth, getDb: () => Database) {
  return createMiddleware<SessionEnv>(async (c, next) => {
    const result = await getAuth().api.getSession({ headers: c.req.raw.headers });
    if (!result) return c.json({ error: "unauthorized" } as const, 401);
    c.set("user", result.user);
    c.set("session", result.session);
    c.set("household", await ensureHousehold(getDb(), result.user.id));
    await next();
  });
}

import type { Database } from "@adulting/database";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { Auth, AuthSession } from "../auth";
import { ensureHousehold, type Caller, type CallersHousehold, type NamedCaller } from "../households";

export type SessionEnv = {
  Variables: { user: AuthSession["user"]; session: AuthSession["session"]; household: CallersHousehold };
};

/** The signed-in user and their Household, for what takes both. */
export function callerOf(c: Pick<Context<SessionEnv>, "get">): Caller {
  return { userId: c.get("user").id, householdId: c.get("household").id };
}

/** The signed-in user and their Household, with their name, for what's sent to someone else in it. */
export function namedCallerOf(c: Pick<Context<SessionEnv>, "get">): NamedCaller {
  return { ...callerOf(c), name: c.get("user").name };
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

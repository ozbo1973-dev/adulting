import type { Database } from "@adulting/database";
import { createMiddleware } from "hono/factory";
import { isAdministrator } from "../administrators";
import type { Auth, AuthSession } from "../auth";
import { callerFor, type Caller } from "../households";
import { endIfSupportAccessOver } from "../support-access-sessions";

export type SessionEnv = {
  Variables: { user: AuthSession["user"]; session: AuthSession["session"]; caller: Caller };
};

export type AdministratorEnv = {
  Variables: { user: AuthSession["user"]; session: AuthSession["session"] };
};

/**
 * The security boundary for private routes: rejects any request without a valid session, and resolves who's asking
 * (the user, their Household and their role in it) once, as the `caller` the handlers behind it pass on.
 * An Administrator is refused before that: they're in no Household, and resolving a Caller would give them one.
 */
export function requireSession(getAuth: () => Auth, getDb: () => Database) {
  return createMiddleware<SessionEnv>(async (c, next) => {
    const result = await getAuth().api.getSession({ headers: c.req.raw.headers });
    if (!result) return c.json({ error: "unauthorized" } as const, 401);
    if (isAdministrator(result.user)) return c.json({ error: "administrator" } as const, 403);
    // An Administrator's Support Access session lasts only while the user's Support Access is on; found over, it's ended.
    if (await endIfSupportAccessOver(getDb(), result)) return c.json({ error: "unauthorized" } as const, 401);
    c.set("user", result.user);
    c.set("session", result.session);
    c.set("caller", await callerFor(getDb(), result.user));
    await next();
  });
}

/**
 * The security boundary for the admin area's routes: only a signed-in Administrator gets past, and only once they've
 * set up TOTP. Until then their password alone signs them in, and all they can do is set it up (Better Auth's endpoints).
 */
export function requireAdministrator(getAuth: () => Auth) {
  return createMiddleware<AdministratorEnv>(async (c, next) => {
    const result = await getAuth().api.getSession({ headers: c.req.raw.headers });
    if (!result) return c.json({ error: "unauthorized" } as const, 401);
    if (!isAdministrator(result.user)) return c.json({ error: "administrators_only" } as const, 403);
    if (!result.user.twoFactorEnabled) return c.json({ error: "two_factor_setup_required" } as const, 403);
    c.set("user", result.user);
    c.set("session", result.session);
    await next();
  });
}

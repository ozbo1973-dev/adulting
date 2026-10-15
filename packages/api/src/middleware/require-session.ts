import { createMiddleware } from "hono/factory";
import type { Auth, AuthSession } from "../auth";

export type SessionEnv = {
  Variables: { user: AuthSession["user"]; session: AuthSession["session"] };
};

/** The security boundary for private routes: rejects any request without a valid session. */
export function requireSession(getAuth: () => Auth) {
  return createMiddleware<SessionEnv>(async (c, next) => {
    const result = await getAuth().api.getSession({ headers: c.req.raw.headers });
    if (!result) return c.json({ error: "unauthorized" } as const, 401);
    c.set("user", result.user);
    c.set("session", result.session);
    await next();
  });
}

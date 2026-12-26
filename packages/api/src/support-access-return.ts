import { schema, type Database } from "@adulting/database";
import type { BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { expireCookie, setSessionCookie } from "better-auth/cookies";
import { eq } from "drizzle-orm";
import { isAdministrator } from "./administrators";
import { endSupportAccessSessions } from "./support-access";

/** Where a browser goes once its Support Access session is over, to get back to the admin area. */
export const SUPPORT_ACCESS_RETURN_PATH = "/support-access/return";

/**
 * The name the `admin` plugin keeps the Administrator's own session under while they use Support Access (its cookie
 * ends with it).
 */
export const ADMINISTRATOR_SESSION_COOKIE = "admin_session";

/**
 * After a Support Access session, back to the admin area: End does this through the `admin` plugin, but a session that
 * expired, or was ended when the user switched Support Access off, is gone, and the plugin can't hand back the
 * Administrator's own session without it. This endpoint does, from the cookie the plugin kept it in, if that session is
 * still good; otherwise it's off to sign in. A Support Access session still in use is ended first.
 */
export function supportAccessReturn(db: Database) {
  return {
    id: "support-access-return",
    endpoints: {
      returnFromSupportAccess: createAuthEndpoint(SUPPORT_ACCESS_RETURN_PATH, { method: "GET" }, async (ctx) => {
        const current = await ctx.getSignedCookie(ctx.context.authCookies.sessionToken.name, ctx.context.secret);
        if (current) await endSupportAccessSessions(db, eq(schema.session.token, current));

        const stash = ctx.context.createAuthCookie(ADMINISTRATOR_SESSION_COOKIE);
        const stashed = await ctx.getSignedCookie(stash.name, ctx.context.secret);
        const [token, dontRemember] = stashed ? stashed.split(":") : [];
        expireCookie(ctx, stash);
        const own = token ? await ctx.context.internalAdapter.findSession(token) : null;
        if (!own || own.session.expiresAt <= new Date() || !isAdministrator(own.user)) throw ctx.redirect("/sign-in");
        if (!dontRemember) expireCookie(ctx, ctx.context.authCookies.dontRememberToken);
        await setSessionCookie(ctx, own, !!dontRemember);
        throw ctx.redirect("/admin");
      }),
    },
  } satisfies BetterAuthPlugin;
}

import { createMiddleware } from "hono/factory";
import type { Auth } from "./auth";
import { SUPPORT_ACCESS_RETURN_PATH } from "./support-access-return";

/**
 * Our routes refused during Support Access: changing who is in the user's Household, the Support Access itself,
 * dismissing the banner telling the user it was used, and sending Feedback, which would be recorded as said by the
 * user. Ending the session (`/api/v1/support-access-session`) isn't one of them.
 */
const REFUSED: { method: string; path: RegExp }[] = [
  { method: "POST", path: /^\/api\/v1\/household\/leave$/ },
  { method: "POST", path: /^\/api\/v1\/household\/invites\/accept$/ },
  { method: "DELETE", path: /^\/api\/v1\/household\/partners\/[^/]+$/ },
  { method: "POST", path: /^\/api\/v1\/household\/partners\/[^/]+\/make-owner$/ },
  { method: "POST", path: /^\/api\/v1\/support-access$/ },
  { method: "DELETE", path: /^\/api\/v1\/support-access$/ },
  { method: "POST", path: /^\/api\/v1\/support-access-notice\/dismiss$/ },
  { method: "POST", path: /^\/api\/v1\/feedback$/ },
];

/**
 * Better Auth's endpoints are about how the user signs in, and an upgrade or a new plugin can add more, so all but
 * these are refused.
 */
const ALLOWED_AUTH_PATHS = ["/get-session", "/sign-out", SUPPORT_ACCESS_RETURN_PATH].map((path) => `/api/auth${path}`);

export function isRefusedDuringSupportAccess(method: string, path: string) {
  const normalized = path.replace(/\/+$/, "").toLowerCase();
  if (normalized.startsWith("/api/auth/")) return !ALLOWED_AUTH_PATHS.includes(normalized);
  return REFUSED.some((act) => act.method === method.toUpperCase() && act.path.test(normalized));
}

/**
 * The one place all of this is refused, ahead of both the API and Better Auth's handler. A Support Access session is
 * the admin plugin's impersonation session.
 */
export function refuseDuringSupportAccess(getAuth: () => Auth) {
  return createMiddleware(async (c, next) => {
    if (isRefusedDuringSupportAccess(c.req.method, c.req.path)) {
      const result = await getAuth().api.getSession({ headers: c.req.raw.headers });
      if (result?.session.impersonatedBy) {
        return c.json(
          {
            error: "not_during_support_access",
            message: "An Administrator using Support Access can't do this.",
          } as const,
          403,
        );
      }
    }
    await next();
  });
}

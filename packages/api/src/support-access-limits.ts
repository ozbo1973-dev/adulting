import { createMiddleware } from "hono/factory";
import type { Auth } from "./auth";

/**
 * Refused during Support Access: changing how the user signs in or who is in their Household, the Support Access
 * itself, dismissing the banner telling the user it was used, and sending Feedback, which would be recorded as said by
 * the user. Ending the session
 * (`/api/v1/support-access-session`) isn't one of them.
 */
const REFUSED: { method: string; path: RegExp }[] = [
  // Our routes.
  { method: "POST", path: /^\/api\/v1\/household\/leave$/ },
  { method: "POST", path: /^\/api\/v1\/household\/invites\/accept$/ },
  { method: "DELETE", path: /^\/api\/v1\/household\/partners\/[^/]+$/ },
  { method: "POST", path: /^\/api\/v1\/household\/partners\/[^/]+\/make-owner$/ },
  { method: "POST", path: /^\/api\/v1\/support-access$/ },
  { method: "DELETE", path: /^\/api\/v1\/support-access$/ },
  { method: "POST", path: /^\/api\/v1\/support-access-notice\/dismiss$/ },
  { method: "POST", path: /^\/api\/v1\/feedback$/ },
  // Better Auth's.
  { method: "POST", path: /^\/api\/auth\/change-password$/ },
  { method: "POST", path: /^\/api\/auth\/change-email$/ },
  { method: "POST", path: /^\/api\/auth\/request-password-reset$/ },
  { method: "POST", path: /^\/api\/auth\/link-social$/ },
  { method: "POST", path: /^\/api\/auth\/unlink-account$/ },
  { method: "POST", path: /^\/api\/auth\/two-factor\/.+$/ },
];

export function isRefusedDuringSupportAccess(method: string, path: string) {
  const normalized = path.replace(/\/+$/, "").toLowerCase();
  return REFUSED.some((act) => act.method === method.toUpperCase() && act.path.test(normalized));
}

/**
 * The one place those acts are refused, ahead of both the API and Better Auth's handler. A Support Access session is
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

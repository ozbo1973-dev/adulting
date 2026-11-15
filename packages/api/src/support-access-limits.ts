import { createMiddleware } from "hono/factory";
import type { Auth } from "./auth";

/**
 * What an Administrator using Support Access can't do as the user: change how they sign in (password, email,
 * Connected Accounts, 2FA) or who is in their Household (leaving, joining another, removing Partners, handing over
 * Ownership), nor the Support Access itself, nor dismiss the banner telling the user it was used. Each is a request, by method and path, to our API or to Better Auth's.
 * Ending the session (`/api/v1/support-access-session`) isn't one of them.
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
  // Better Auth's.
  { method: "POST", path: /^\/api\/auth\/change-password$/ },
  { method: "POST", path: /^\/api\/auth\/change-email$/ },
  { method: "POST", path: /^\/api\/auth\/request-password-reset$/ },
  { method: "POST", path: /^\/api\/auth\/link-social$/ },
  { method: "POST", path: /^\/api\/auth\/unlink-account$/ },
  { method: "POST", path: /^\/api\/auth\/two-factor\/.+$/ },
];

/** Whether a request is one of the acts refused during a Support Access session. */
export function isRefusedDuringSupportAccess(method: string, path: string) {
  const normalized = path.replace(/\/+$/, "").toLowerCase();
  return REFUSED.some((act) => act.method === method.toUpperCase() && act.path.test(normalized));
}

/**
 * The one place those acts are refused, ahead of both the API and Better Auth's handler: a Support Access session
 * (the admin plugin's impersonation session) gets a 403. The session is only looked up for a refused act's request.
 */
export function refuseDuringSupportAccess(getAuth: () => Auth) {
  return createMiddleware(async (c, next) => {
    if (isRefusedDuringSupportAccess(c.req.method, c.req.path)) {
      const result = await getAuth().api.getSession({ headers: c.req.raw.headers });
      if (result?.session.impersonatedBy) {
        return c.json(
          { error: "not_during_support_access", message: "An Administrator using Support Access can't do this." } as const,
          403,
        );
      }
    }
    await next();
  });
}

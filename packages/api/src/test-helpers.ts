import type { createApp } from "./app";
import type { Email } from "./email";

export const origin = "http://localhost:3000";

export const testSecret = "test-secret-that-is-at-least-32-characters";

type App = ReturnType<typeof createApp>;

/** Household email for a test that sends none: it drops what it's given. */
export const unsentInviteMail = () => ({ sendEmail: async () => undefined, appUrl: origin });

export function post(app: App, path: string, body: unknown, headers: Record<string, string> = {}) {
  return app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", origin, ...headers },
    body: JSON.stringify(body),
  });
}

/** The first link in the latest email, as a same-origin path. */
export function linkIn(email: Email | undefined) {
  const url = email?.text.match(/https?:\/\/\S+/)?.[0];
  if (!url) throw new Error("no link in email");
  const { pathname, search } = new URL(url);
  return pathname + search;
}

/** `name=value` pairs from Set-Cookie, ready to send back as a Cookie header. Expired cookies are left out. */
export function cookiesFrom(res: Response) {
  return res.headers
    .getSetCookie()
    .filter((cookie) => !/;\s*max-age=0\b/i.test(cookie))
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

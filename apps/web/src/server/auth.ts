import "server-only";
import { createAuth, type Auth, type SocialProvider } from "@adulting/api";
import { waitUntil } from "@vercel/functions";
import { getDb } from "./db";
import { emailSender } from "./email";
import { getServerEnv } from "./env";

let auth: Auth | undefined;

export function getAuth(): Auth {
  const env = getServerEnv();
  auth ??= createAuth({
    db: getDb(),
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    // On a preview, BETTER_AUTH_URL is the branch URL; the deployment's own URL must work too.
    trustedOrigins: env.VERCEL_URL ? [`https://${env.VERCEL_URL}`] : [],
    sendEmail: emailSender(),
    runInBackground: waitUntil,
    socialProviders: env.socialProviders,
    googleCalendarEnabled: env.googleCalendarEnabled,
    outlookCalendarEnabled: env.outlookCalendarEnabled,
  });
  return auth;
}

/** The providers whose OAuth clients are configured, in the order their buttons appear. */
export function getSocialProviders(): SocialProvider[] {
  const { socialProviders } = getServerEnv();
  return (["google", "microsoft"] as const).filter((provider) => socialProviders[provider]);
}

import "server-only";
import { createAuth, createEmailSender, type Auth, type SocialProvider } from "@adulting/api";
import { waitUntil } from "@vercel/functions";
import { getDb } from "./db";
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
    // EMAIL_FROM is guaranteed by the env schema whenever a Resend key is set.
    sendEmail: createEmailSender({ resendApiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM ?? "" }),
    runInBackground: waitUntil,
    socialProviders: env.socialProviders,
  });
  return auth;
}

/** The providers whose OAuth clients are configured, in the order their buttons appear. */
export function getSocialProviders(): SocialProvider[] {
  const { socialProviders } = getServerEnv();
  return (["google", "microsoft"] as const).filter((provider) => socialProviders[provider]);
}

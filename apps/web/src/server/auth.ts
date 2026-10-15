import "server-only";
import { createAuth, createEmailSender, type Auth } from "@adulting/api";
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
    // EMAIL_FROM is guaranteed by the env schema whenever a Resend key is set.
    sendEmail: createEmailSender({ resendApiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM ?? "" }),
    runInBackground: waitUntil,
  });
  return auth;
}

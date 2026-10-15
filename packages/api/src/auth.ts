import { schema, type Database } from "@adulting/database";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@adulting/validation";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import type { SendEmail } from "./email";

export type AuthConfig = {
  db: Database;
  /** Public origin the app is served from; email links point here. */
  baseURL: string;
  secret: string;
  /** Other origins allowed to call auth endpoints, e.g. a Vercel deployment's own URL. */
  trustedOrigins?: string[];
  sendEmail: SendEmail;
  /** Keeps work alive after the response is sent (Vercel `waitUntil`); emails are never awaited by requests. */
  runInBackground?: (promise: Promise<unknown>) => void;
};

export function createAuth({ db, baseURL, secret, trustedOrigins, sendEmail, runInBackground }: AuthConfig) {
  return betterAuth({
    baseURL,
    basePath: "/api/auth",
    secret,
    trustedOrigins,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    account: { modelName: "authAccount" },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ user, url }) =>
        sendEmail({
          to: user.email,
          subject: "Reset your Adulting password",
          text: `Reset your password by opening this link:\n\n${url}\n\nIf you didn't ask for this, ignore this email.`,
        }),
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: ({ user, url }) =>
        sendEmail({
          to: user.email,
          subject: "Verify your Adulting email",
          text: `Verify your email address by opening this link:\n\n${url}`,
        }),
    },
    rateLimit: { enabled: true, storage: "database" },
    advanced: {
      // Better Auth awaits emails unless a handler is set, and logs failures itself before handing
      // the promise over. Without a platform handler (tests, plain Node) the promise just runs on.
      backgroundTasks: { handler: runInBackground ?? (() => {}) },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type AuthSession = Auth["$Infer"]["Session"];

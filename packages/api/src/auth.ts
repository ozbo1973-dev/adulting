import { schema, type Database } from "@adulting/database";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@adulting/validation";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createAuthMiddleware } from "better-auth/api";
import { admin } from "better-auth/plugins/admin";
import { twoFactor } from "better-auth/plugins/two-factor";
import { eq } from "drizzle-orm";
import { recordSignIn } from "./listed-users";
import { isAdministrator, isForAdministrator } from "./administrators";
import type { SendEmail } from "./email";
import { checkCalendarLinkRequest } from "./calendar-connections";
import { ensureHousehold } from "./households";
import { encryptIdToken } from "./id-token";
import { endSupportAccessSessions, supportAccessSessionEnd } from "./support-access";
import { supportAccessReturn } from "./support-access-return";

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
  /** Sign in with Google / Microsoft; a provider is offered only when its OAuth client is configured. */
  socialProviders?: Partial<Record<SocialProvider, OAuthClient>>;
  /** Whether Google Calendar is switched on; off, `link-social` refuses its scopes. */
  googleCalendarEnabled?: boolean;
  /** Whether Outlook calendars are switched on; off, `link-social` refuses their scopes. */
  outlookCalendarEnabled?: boolean;
  /**
   * How passwords are hashed and checked; Better Auth's scrypt when left out, as everywhere but tests.
   * Tests sign up several people each, and at ~100ms a hash, scrypt was most of their time.
   */
  passwordHashing?: PasswordHashing;
};

export type PasswordHashing = {
  hash: (password: string) => Promise<string>;
  verify: (data: { hash: string; password: string }) => Promise<boolean>;
};

export type SocialProvider = "google" | "microsoft";

export type OAuthClient = { clientId: string; clientSecret: string };

/** The tenant id on every personal (consumer) Microsoft account's tokens. */
export const MICROSOFT_PERSONAL_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";

/**
 * The `admin` plugin's HTTP endpoints, each switched off. A ticket that needs one over HTTP guards it, then drops it here.
 * Support Access sessions are started and ended by our own routes (`support-access-sessions.ts`), which call the
 * plugin server-side after our checks, so `impersonate-user` and `stop-impersonating` stay off too.
 */
const ADMIN_PLUGIN_PATHS = [
  "set-role",
  "get-user",
  "create-user",
  "update-user",
  "list-users",
  "list-user-sessions",
  "unban-user",
  "ban-user",
  "impersonate-user",
  "stop-impersonating",
  "revoke-user-session",
  "revoke-user-sessions",
  "remove-user",
  "set-user-password",
  "has-permission",
].map((path) => `/admin/${path}`);

/** The `twoFactor` plugin's endpoints that finish a sign-in with a code, each of which could trust the device. */
const TWO_FACTOR_VERIFY_PATHS = ["/two-factor/verify-totp", "/two-factor/verify-backup-code"];

export function createAuth({
  db,
  baseURL,
  secret,
  trustedOrigins,
  sendEmail,
  runInBackground,
  socialProviders = {},
  googleCalendarEnabled = false,
  outlookCalendarEnabled = false,
  passwordHashing,
}: AuthConfig) {
  return betterAuth({
    baseURL,
    basePath: "/api/auth",
    secret,
    trustedOrigins,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    account: {
      modelName: "authAccount",
      encryptOAuthTokens: true,
      // Linking from settings happens while signed in, so the provider account may use another email.
      // Automatic linking at sign-in still needs the same, verified email.
      accountLinking: { enabled: true, allowDifferentEmails: true },
    },
    databaseHooks: {
      // Every way of signing up comes through here.
      user: {
        create: {
          after: async (user) => {
            // An Administrator isn't in any Household.
            if (isAdministrator(user)) return;
            await ensureHousehold(db, user.id);
          },
        },
      },
      // Every way of signing in comes through here. A Support Access session is an Administrator's, not the user's.
      session: {
        create: {
          after: async (session) => {
            if (session.impersonatedBy) return;
            await recordSignIn(db, session.userId, session.createdAt);
          },
        },
        // Better Auth refreshes a session to 7 days from now as it's used. A Support Access session never outlasts
        // the user's Support Access: refreshed, it still ends when that does.
        update: {
          before: async (data, ctx) => {
            const refreshing = ctx?.context.session?.session as { userId: string; expiresAt: Date; impersonatedBy?: string | null } | undefined;
            if (!data.expiresAt || !refreshing?.impersonatedBy) return;
            const end = await supportAccessSessionEnd(db, refreshing);
            if (new Date(data.expiresAt) > end) return { data: { ...data, expiresAt: end } };
          },
        },
        // Signing out, expiring, End: however Better Auth deletes a Support Access session, its ending is recorded.
        delete: {
          before: async (session) => {
            if (session.impersonatedBy) await endSupportAccessSessions(db, eq(schema.session.token, session.token));
          },
        },
      },
      account: {
        create: { before: async (account) => ({ data: await encryptIdToken(account, secret) }) },
        update: { before: async (account) => ({ data: await encryptIdToken(account, secret) }) },
      },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      revokeSessionsOnPasswordReset: true,
      password: passwordHashing,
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
    // Basic profile/email scopes only (each provider's defaults).
    socialProviders: {
      google: socialProviders.google,
      microsoft: socialProviders.microsoft && {
        ...socialProviders.microsoft,
        tenantId: "common",
        // Keeps a base64 photo out of the user row, and the Graph call out of every sign-in.
        disableProfilePhoto: true,
        // Personal accounts' emails are verified by Microsoft but rarely carry an email_verified claim,
        // and some tokens carry the address only as the sign-in name. A work or school account's email
        // is whatever its organisation set, so it stays unverified.
        mapProfileToUser: (profile) =>
          profile.tid === MICROSOFT_PERSONAL_TENANT
            ? { emailVerified: true, email: profile.email ?? profile.preferred_username }
            : {},
      },
    },
    user: {
      // Google and Microsoft sign-ins count as verified, so one whose email the provider hasn't verified
      // is refused outright: no user is created, linked or emailed on the strength of an unproven address.
      // Work and school Microsoft accounts are refused for sign-in and calendars alike, with their own error.
      validateUserInfo: async ({ user, source }) => {
        if (source.method !== "oauth") return undefined;
        // An Administrator signs in with a password and TOTP only (a provider would skip the code), and their email is never a user's.
        if (await isForAdministrator(db, user)) return { error: "administrator_social_sign_in" };
        if (source.oauth?.providerId === "microsoft" && source.oauth.profile?.tid !== MICROSOFT_PERSONAL_TENANT) {
          return { error: "work_school_microsoft_account" };
        }
        return user.emailVerified ? undefined : { error: "unverified_provider_email" };
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // Calendar scopes are asked for only at "Connect calendar", never at sign-in.
        if (ctx.path === "/link-social") {
          const body = checkCalendarLinkRequest(ctx.body, { googleCalendarEnabled, outlookCalendarEnabled });
          return body && { context: { body } };
        }
        // No device is trusted to skip the code: an Administrator gives one at every sign-in.
        if (TWO_FACTOR_VERIFY_PATHS.includes(ctx.path) && ctx.body?.trustDevice) {
          return { context: { body: { ...ctx.body, trustDevice: false } } };
        }
      }),
    },
    plugins: [
      // For the Administrator role and Support Access sessions only (ADR 0007). Listing and deleting users is ours.
      admin(),
      // TOTP, which every Administrator must set up (`requireAdministrator` holds them to it). Once it's on, signing in
      // with a password asks for a code before giving a session.
      twoFactor({ issuer: "Adulting" }),
      // Back to the admin area from a Support Access session that ended without End.
      supportAccessReturn(db),
    ],
    // None of the plugin's endpoints answers over HTTP: removing a user or setting a role there would skip Households
    // and the Administrator rules. The server can still call them, as `createAdministrator` does.
    disabledPaths: ADMIN_PLUGIN_PATHS,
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

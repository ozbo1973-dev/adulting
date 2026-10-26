import { z } from "zod";

/** Blank values in .env (`RESEND_API_KEY=`) count as unset. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

/** The database connection, shared by the server and migrations. */
const databaseEnvSchema = z.object({
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: "DATABASE_URL must be a postgres:// or postgresql:// connection string",
  }),
});

/** What Drizzle Kit migrations need: Neon's direct connection when set, since the pooled one is for the app. */
export const migrationEnvSchema = databaseEnvSchema
  .extend({
    DATABASE_URL_UNPOOLED: optional(
      z.url({ protocol: /^postgres(ql)?$/, error: "DATABASE_URL_UNPOOLED must be a postgres:// connection string" }),
    ),
  })
  .transform((env) => ({ migrationUrl: env.DATABASE_URL_UNPOOLED ?? env.DATABASE_URL }));

const betterAuthSecret = z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters");

/** What the dev seed (`pnpm db:seed`) needs: the database, and the secret the app signs in with. */
export const seedEnvSchema = databaseEnvSchema.extend({ BETTER_AUTH_SECRET: betterAuthSecret });

const httpUrl = z.url({ protocol: /^https?$/, error: "BETTER_AUTH_URL must be the app's http(s) origin" });

/** Resend: emails are sent once a key is set, from EMAIL_FROM; without one they're printed instead. */
const emailEnv = { RESEND_API_KEY: optional(z.string()), EMAIL_FROM: optional(z.string()) };

/** The check, for each schema that takes `emailEnv`, that a Resend key comes with a sender. */
const emailFromWithKey: [
  (env: { RESEND_API_KEY?: string; EMAIL_FROM?: string }) => unknown,
  { path: string[]; error: string },
] = [
  (env) => !env.RESEND_API_KEY || env.EMAIL_FROM,
  { path: ["EMAIL_FROM"], error: "EMAIL_FROM is required when RESEND_API_KEY is set" },
];

/**
 * What `pnpm reminders:sweep` needs: the database, and Resend to email Reminders, linking to the app at
 * BETTER_AUTH_URL, the local dev server unless set.
 */
export const sweepEnvSchema = databaseEnvSchema
  .extend({
    ...emailEnv,
    BETTER_AUTH_URL: z.preprocess((value) => (value === "" ? undefined : value), httpUrl.default("http://localhost:3000")),
  })
  .refine(...emailFromWithKey);

/** Environment variables the server needs; parsed once at startup of each server-side entry point. */
export const serverEnvSchema = databaseEnvSchema
  .extend({
    BETTER_AUTH_SECRET: betterAuthSecret,
    BETTER_AUTH_URL: optional(httpUrl),
    ...emailEnv,
    GOOGLE_CLIENT_ID: optional(z.string()),
    GOOGLE_CLIENT_SECRET: optional(z.string()),
    MICROSOFT_CLIENT_ID: optional(z.string()),
    MICROSOFT_CLIENT_SECRET: optional(z.string()),
    // Google Calendar connections, off until Google's sensitive-scope verification passes; needs the Google client.
    GOOGLE_CALENDAR_ENABLED: optional(z.enum(["true", "false"], { error: "GOOGLE_CALENDAR_ENABLED must be true or false" })),
    // Outlook calendar connections, off until they work end to end against the Entra app; needs the Microsoft client.
    OUTLOOK_CALENDAR_ENABLED: optional(z.enum(["true", "false"], { error: "OUTLOOK_CALENDAR_ENABLED must be true or false" })),
    // Upstash QStash's signing keys, which the reminder sweep's requests are checked against.
    QSTASH_CURRENT_SIGNING_KEY: optional(z.string()),
    QSTASH_NEXT_SIGNING_KEY: optional(z.string()),
    // Set by Vercel: hostnames without a protocol.
    VERCEL_ENV: optional(z.enum(["production", "preview", "development"])),
    VERCEL_URL: optional(z.string()),
    VERCEL_BRANCH_URL: optional(z.string()),
  })
  .refine(...emailFromWithKey)
  .refine((env) => !env.GOOGLE_CLIENT_ID === !env.GOOGLE_CLIENT_SECRET, {
    path: ["GOOGLE_CLIENT_SECRET"],
    error: "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET together, or neither",
  })
  .refine((env) => !env.MICROSOFT_CLIENT_ID === !env.MICROSOFT_CLIENT_SECRET, {
    path: ["MICROSOFT_CLIENT_SECRET"],
    error: "Set MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET together, or neither",
  })
  .refine((env) => env.GOOGLE_CALENDAR_ENABLED !== "true" || env.GOOGLE_CLIENT_ID, {
    path: ["GOOGLE_CALENDAR_ENABLED"],
    error: "GOOGLE_CALENDAR_ENABLED needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET",
  })
  .refine((env) => env.OUTLOOK_CALENDAR_ENABLED !== "true" || env.MICROSOFT_CLIENT_ID, {
    path: ["OUTLOOK_CALENDAR_ENABLED"],
    error: "OUTLOOK_CALENDAR_ENABLED needs MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET",
  })
  .refine((env) => !env.QSTASH_CURRENT_SIGNING_KEY === !env.QSTASH_NEXT_SIGNING_KEY, {
    path: ["QSTASH_NEXT_SIGNING_KEY"],
    error: "Set QSTASH_CURRENT_SIGNING_KEY and QSTASH_NEXT_SIGNING_KEY together, or neither",
  })
  .transform((env, ctx) => {
    // Previews get a new URL per deployment, so they fall back to Vercel's; production must be explicit.
    const vercelHost = env.VERCEL_ENV === "production" ? undefined : (env.VERCEL_BRANCH_URL ?? env.VERCEL_URL);
    const authUrl = env.BETTER_AUTH_URL ?? (vercelHost && `https://${vercelHost}`);
    if (!authUrl) {
      ctx.addIssue({
        code: "custom",
        path: ["BETTER_AUTH_URL"],
        message: "BETTER_AUTH_URL is required outside Vercel preview deployments",
      });
      return z.NEVER;
    }
    // Each sign-in provider is offered only once its OAuth client is configured.
    const oauthClient = (clientId?: string, clientSecret?: string) =>
      clientId && clientSecret ? { clientId, clientSecret } : undefined;
    const google = oauthClient(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
    const microsoft = oauthClient(env.MICROSOFT_CLIENT_ID, env.MICROSOFT_CLIENT_SECRET);
    // The reminder sweep can be triggered only once both keys are set.
    const qstashSigningKeys =
      env.QSTASH_CURRENT_SIGNING_KEY && env.QSTASH_NEXT_SIGNING_KEY
        ? { currentSigningKey: env.QSTASH_CURRENT_SIGNING_KEY, nextSigningKey: env.QSTASH_NEXT_SIGNING_KEY }
        : undefined;
    return {
      ...env,
      BETTER_AUTH_URL: authUrl,
      socialProviders: { ...(google && { google }), ...(microsoft && { microsoft }) },
      googleCalendarEnabled: env.GOOGLE_CALENDAR_ENABLED === "true" && google !== undefined,
      outlookCalendarEnabled: env.OUTLOOK_CALENDAR_ENABLED === "true" && microsoft !== undefined,
      qstashSigningKeys,
    };
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

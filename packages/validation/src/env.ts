import { z } from "zod";

/** Blank values in .env (`RESEND_API_KEY=`) count as unset. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

/** What database tooling (Drizzle Kit) needs, without the app's other secrets. */
export const databaseEnvSchema = z.object({
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: "DATABASE_URL must be a postgres:// or postgresql:// connection string",
  }),
});

/** Environment variables the server needs; parsed once at startup of each server-side entry point. */
export const serverEnvSchema = databaseEnvSchema
  .extend({
    BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
    BETTER_AUTH_URL: z.url({ protocol: /^https?$/, error: "BETTER_AUTH_URL must be the app's http(s) origin" }),
    RESEND_API_KEY: optional(z.string()),
    EMAIL_FROM: optional(z.string()),
  })
  .refine((env) => !env.RESEND_API_KEY || env.EMAIL_FROM, {
    path: ["EMAIL_FROM"],
    error: "EMAIL_FROM is required when RESEND_API_KEY is set",
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

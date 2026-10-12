import { z } from "zod";

/** Environment variables the server needs; parsed once at startup of each server-side entry point. */
export const serverEnvSchema = z.object({
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: "DATABASE_URL must be a postgres:// or postgresql:// connection string",
  }),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

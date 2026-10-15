import { describe, expect, it } from "vitest";
import { serverEnvSchema } from "./env";

const valid = {
  DATABASE_URL: "postgres://adulting:adulting@localhost:5432/adulting",
  BETTER_AUTH_SECRET: "a-local-secret-that-is-32-chars!",
  BETTER_AUTH_URL: "http://localhost:3000",
};

describe("serverEnvSchema", () => {
  it("accepts a Postgres connection string", () => {
    const env = serverEnvSchema.parse(valid);

    expect(env.DATABASE_URL).toBe("postgres://adulting:adulting@localhost:5432/adulting");
  });

  it("accepts a Neon-style postgresql:// URL", () => {
    const result = serverEnvSchema.safeParse({
      ...valid,
      DATABASE_URL: "postgresql://user:pw@ep-cool-name.eu-central-1.aws.neon.tech/adulting?sslmode=require",
    });

    expect(result.success).toBe(true);
  });

  it("rejects a missing DATABASE_URL", () => {
    expect(serverEnvSchema.safeParse({ ...valid, DATABASE_URL: undefined }).success).toBe(false);
  });

  it("rejects a URL that is not Postgres", () => {
    expect(serverEnvSchema.safeParse({ ...valid, DATABASE_URL: "https://example.com" }).success).toBe(false);
  });

  it("rejects an auth secret shorter than 32 characters", () => {
    expect(serverEnvSchema.safeParse({ ...valid, BETTER_AUTH_SECRET: "too-short" }).success).toBe(false);
  });

  it("rejects a missing BETTER_AUTH_URL", () => {
    expect(serverEnvSchema.safeParse({ ...valid, BETTER_AUTH_URL: undefined }).success).toBe(false);
  });

  it("treats a blank RESEND_API_KEY as unset, so emails are logged locally", () => {
    const env = serverEnvSchema.parse({ ...valid, RESEND_API_KEY: "" });

    expect(env.RESEND_API_KEY).toBeUndefined();
  });

  it("requires EMAIL_FROM once RESEND_API_KEY is set", () => {
    const withKey = { ...valid, RESEND_API_KEY: "re_123" };

    expect(serverEnvSchema.safeParse(withKey).success).toBe(false);
    expect(serverEnvSchema.safeParse({ ...withKey, EMAIL_FROM: "Adulting <hello@example.com>" }).success).toBe(true);
  });
});

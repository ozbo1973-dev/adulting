import { describe, expect, it } from "vitest";
import { migrationEnvSchema, serverEnvSchema } from "./env";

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

  describe("Google and Microsoft sign-in", () => {
    it("is off when no OAuth client is set", () => {
      const env = serverEnvSchema.parse({ ...valid, GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "" });

      expect(env.socialProviders).toEqual({});
    });

    it("turns on each provider whose client ID and secret are both set", () => {
      const env = serverEnvSchema.parse({
        ...valid,
        GOOGLE_CLIENT_ID: "google-id",
        GOOGLE_CLIENT_SECRET: "google-secret",
        MICROSOFT_CLIENT_ID: "",
        MICROSOFT_CLIENT_SECRET: "",
      });

      expect(env.socialProviders).toEqual({ google: { clientId: "google-id", clientSecret: "google-secret" } });
    });

    it("rejects a client ID without its secret", () => {
      const result = serverEnvSchema.safeParse({ ...valid, MICROSOFT_CLIENT_ID: "microsoft-id" });

      expect(result.success).toBe(false);
    });
  });

  describe("BETTER_AUTH_URL on Vercel", () => {
    const preview = {
      ...valid,
      BETTER_AUTH_URL: undefined,
      VERCEL_ENV: "preview",
      VERCEL_URL: "adulting-abc123-team.vercel.app",
      VERCEL_BRANCH_URL: "adulting-git-feature-team.vercel.app",
    };

    it("falls back to the branch URL on a preview, so links stay stable across pushes", () => {
      expect(serverEnvSchema.parse(preview).BETTER_AUTH_URL).toBe("https://adulting-git-feature-team.vercel.app");
    });

    it("falls back to the deployment URL when there is no branch URL", () => {
      const env = serverEnvSchema.parse({ ...preview, VERCEL_BRANCH_URL: undefined });

      expect(env.BETTER_AUTH_URL).toBe("https://adulting-abc123-team.vercel.app");
    });

    it("prefers an explicit BETTER_AUTH_URL", () => {
      const env = serverEnvSchema.parse({ ...preview, BETTER_AUTH_URL: "https://preview.example.com" });

      expect(env.BETTER_AUTH_URL).toBe("https://preview.example.com");
    });

    it("requires an explicit BETTER_AUTH_URL in production", () => {
      expect(serverEnvSchema.safeParse({ ...preview, VERCEL_ENV: "production" }).success).toBe(false);
    });
  });
});

describe("migrationEnvSchema", () => {
  const pooled = "postgresql://user:pw@ep-cool-name-pooler.eu-central-1.aws.neon.tech/adulting?sslmode=require";
  const direct = "postgresql://user:pw@ep-cool-name.eu-central-1.aws.neon.tech/adulting?sslmode=require";

  it("migrates over Neon's unpooled connection when it is set", () => {
    const env = migrationEnvSchema.parse({ DATABASE_URL: pooled, DATABASE_URL_UNPOOLED: direct });
    expect(env.migrationUrl).toBe(direct);
  });

  it("falls back to DATABASE_URL locally", () => {
    const env = migrationEnvSchema.parse({ DATABASE_URL: valid.DATABASE_URL, DATABASE_URL_UNPOOLED: "" });
    expect(env.migrationUrl).toBe(valid.DATABASE_URL);
  });
});

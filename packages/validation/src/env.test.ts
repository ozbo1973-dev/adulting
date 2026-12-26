import { describe, expect, it } from "vitest";
import { migrationEnvSchema, serverEnvSchema, sweepEnvSchema } from "./env";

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

  describe("the reminder sweep's QStash signing keys", () => {
    it("are unset until both are given, so the sweep can't be triggered", () => {
      expect(
        serverEnvSchema.parse({ ...valid, QSTASH_CURRENT_SIGNING_KEY: "", QSTASH_NEXT_SIGNING_KEY: "" })
          .qstashSigningKeys,
      ).toBeUndefined();
    });

    it("are both keys once both are set", () => {
      const env = serverEnvSchema.parse({
        ...valid,
        QSTASH_CURRENT_SIGNING_KEY: "sig_current",
        QSTASH_NEXT_SIGNING_KEY: "sig_next",
      });

      expect(env.qstashSigningKeys).toEqual({ currentSigningKey: "sig_current", nextSigningKey: "sig_next" });
    });

    it("rejects one without the other", () => {
      expect(serverEnvSchema.safeParse({ ...valid, QSTASH_CURRENT_SIGNING_KEY: "sig_current" }).success).toBe(false);
    });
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

  describe("Google Calendar", () => {
    const google = { GOOGLE_CLIENT_ID: "google-id", GOOGLE_CLIENT_SECRET: "google-secret" };

    it("is off unless switched on", () => {
      expect(serverEnvSchema.parse({ ...valid, ...google }).googleCalendarEnabled).toBe(false);
      expect(serverEnvSchema.parse({ ...valid, ...google, GOOGLE_CALENDAR_ENABLED: "" }).googleCalendarEnabled).toBe(
        false,
      );
      expect(
        serverEnvSchema.parse({ ...valid, ...google, GOOGLE_CALENDAR_ENABLED: "false" }).googleCalendarEnabled,
      ).toBe(false);
    });

    it("is on when switched on with Google's OAuth client set", () => {
      const env = serverEnvSchema.parse({ ...valid, ...google, GOOGLE_CALENDAR_ENABLED: "true" });

      expect(env.googleCalendarEnabled).toBe(true);
    });

    it("rejects being switched on without Google's OAuth client", () => {
      expect(serverEnvSchema.safeParse({ ...valid, GOOGLE_CALENDAR_ENABLED: "true" }).success).toBe(false);
    });

    it("rejects a value other than true or false", () => {
      expect(serverEnvSchema.safeParse({ ...valid, ...google, GOOGLE_CALENDAR_ENABLED: "yes" }).success).toBe(false);
    });
  });

  describe("Outlook calendar", () => {
    const microsoft = { MICROSOFT_CLIENT_ID: "microsoft-id", MICROSOFT_CLIENT_SECRET: "microsoft-secret" };

    it("is off unless switched on", () => {
      expect(serverEnvSchema.parse({ ...valid, ...microsoft }).outlookCalendarEnabled).toBe(false);
      expect(
        serverEnvSchema.parse({ ...valid, ...microsoft, OUTLOOK_CALENDAR_ENABLED: "" }).outlookCalendarEnabled,
      ).toBe(false);
      expect(
        serverEnvSchema.parse({ ...valid, ...microsoft, OUTLOOK_CALENDAR_ENABLED: "false" }).outlookCalendarEnabled,
      ).toBe(false);
    });

    it("is on when switched on with Microsoft's OAuth client set, independently of Google Calendar", () => {
      const env = serverEnvSchema.parse({ ...valid, ...microsoft, OUTLOOK_CALENDAR_ENABLED: "true" });

      expect(env.outlookCalendarEnabled).toBe(true);
      expect(env.googleCalendarEnabled).toBe(false);
    });

    it("rejects being switched on without Microsoft's OAuth client", () => {
      expect(serverEnvSchema.safeParse({ ...valid, OUTLOOK_CALENDAR_ENABLED: "true" }).success).toBe(false);
    });

    it("rejects a value other than true or false", () => {
      expect(serverEnvSchema.safeParse({ ...valid, ...microsoft, OUTLOOK_CALENDAR_ENABLED: "yes" }).success).toBe(
        false,
      );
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

describe("sweepEnvSchema", () => {
  it("links Reminder emails to the local dev server unless BETTER_AUTH_URL is set", () => {
    expect(sweepEnvSchema.parse({ DATABASE_URL: valid.DATABASE_URL, BETTER_AUTH_URL: "" }).BETTER_AUTH_URL).toBe(
      "http://localhost:3000",
    );
    expect(
      sweepEnvSchema.parse({ DATABASE_URL: valid.DATABASE_URL, BETTER_AUTH_URL: "https://a.example" }).BETTER_AUTH_URL,
    ).toBe("https://a.example");
  });

  it("requires EMAIL_FROM once RESEND_API_KEY is set", () => {
    expect(sweepEnvSchema.safeParse({ DATABASE_URL: valid.DATABASE_URL, RESEND_API_KEY: "re_123" }).success).toBe(
      false,
    );
  });
});

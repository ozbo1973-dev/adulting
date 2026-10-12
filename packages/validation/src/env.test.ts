import { describe, expect, it } from "vitest";
import { serverEnvSchema } from "./env";

describe("serverEnvSchema", () => {
  it("accepts a Postgres connection string", () => {
    const env = serverEnvSchema.parse({
      DATABASE_URL: "postgres://adulting:adulting@localhost:5432/adulting",
    });

    expect(env.DATABASE_URL).toBe("postgres://adulting:adulting@localhost:5432/adulting");
  });

  it("accepts a Neon-style postgresql:// URL", () => {
    const result = serverEnvSchema.safeParse({
      DATABASE_URL: "postgresql://user:pw@ep-cool-name.eu-central-1.aws.neon.tech/adulting?sslmode=require",
    });

    expect(result.success).toBe(true);
  });

  it("rejects a missing DATABASE_URL", () => {
    expect(serverEnvSchema.safeParse({}).success).toBe(false);
  });

  it("rejects a URL that is not Postgres", () => {
    expect(serverEnvSchema.safeParse({ DATABASE_URL: "https://example.com" }).success).toBe(false);
  });
});

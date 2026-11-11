import { describe, expect, it } from "vitest";
import { assertLocalDatabase } from "./guard";

describe("the seed's database guard", () => {
  it.each([
    "postgres://adulting:adulting@localhost:5432/adulting",
    "postgresql://adulting:adulting@127.0.0.1:5432/adulting",
    "postgres://adulting:adulting@[::1]:5432/adulting",
    "postgres://adulting:adulting@postgres:5432/adulting",
  ])("allows a local database (%s)", (url) => {
    expect(() => assertLocalDatabase(url, { allowRemote: false })).not.toThrow();
  });

  it("refuses a remote database", () => {
    const neon = "postgresql://user:secret@ep-cool-name-123.us-east-2.aws.neon.tech/neondb?sslmode=require";

    expect(() => assertLocalDatabase(neon, { allowRemote: false })).toThrow(/--allow-remote/);
  });

  it("refuses a remote host passed as a query parameter", () => {
    const sneaky = "postgres://user:secret@localhost/neondb?host=ep-cool-name-123.us-east-2.aws.neon.tech";

    expect(() => assertLocalDatabase(sneaky, { allowRemote: false })).toThrow(/--allow-remote/);
  });

  it("does not echo the connection string's password", () => {
    const neon = "postgresql://user:secret@ep-cool-name-123.us-east-2.aws.neon.tech/neondb";

    expect(() => assertLocalDatabase(neon, { allowRemote: false })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("secret") }),
    );
  });

  it("allows a remote database with the override", () => {
    const neon = "postgresql://user:secret@ep-cool-name-123.us-east-2.aws.neon.tech/neondb";

    expect(() => assertLocalDatabase(neon, { allowRemote: true })).not.toThrow();
  });
});

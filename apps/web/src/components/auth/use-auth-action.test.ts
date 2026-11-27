import { describe, expect, it } from "vitest";
import { attempt } from "./use-auth-action";

describe("attempt", () => {
  it("resolves to the call's data when it succeeds", async () => {
    const result = await attempt(async () => ({ data: { user: "ada" }, error: null }), "Couldn't sign in. Try again.");
    expect(result).toEqual({ data: { user: "ada" } });
  });

  it("shows Better Auth's message for a returned error", async () => {
    const result = await attempt(
      async () => ({ data: null, error: { status: 401, message: "Invalid email or password" } }),
      "Couldn't sign in. Try again.",
    );
    expect(result).toEqual({ error: "Invalid email or password" });
  });

  it("shows the fallback for a returned error with no message", async () => {
    const result = await attempt(async () => ({ data: null, error: { status: 500 } }), "Couldn't sign in. Try again.");
    expect(result).toEqual({ error: "Couldn't sign in. Try again." });
  });

  it("shows what a fallback function makes of a returned error", async () => {
    const result = await attempt(
      async () => ({ data: null, error: { status: 403, message: "Email not verified" } }),
      signInMessage,
    );
    expect(result).toEqual({ error: "Verify your email before signing in." });
  });

  it("shows the fallback when the call throws", async () => {
    const result = await attempt(async () => {
      throw new TypeError("Failed to fetch");
    }, "Couldn't sign in. Try again.");
    expect(result).toEqual({ error: "Couldn't sign in. Try again." });
  });

  it("shows what a fallback function makes of no error details when the call throws", async () => {
    const result = await attempt(async () => {
      throw new TypeError("Failed to fetch");
    }, signInMessage);
    expect(result).toEqual({ error: "Couldn't sign in. Try again." });
  });
});

function signInMessage({ status, message }: { status?: number; message?: string }) {
  return status === 403 ? "Verify your email before signing in." : (message ?? "Couldn't sign in. Try again.");
}

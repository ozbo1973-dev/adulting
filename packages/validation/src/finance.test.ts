import { describe, expect, it } from "vitest";
import { accountCreateSchema, accountUpdateSchema } from "./finance";

const account = { name: "Joint Checking", type: "checking", collectionId: "3f1c9f0e-8a5b-4d2e-9c1a-2b3c4d5e6f70" };

function websiteOf(website: unknown) {
  return accountCreateSchema.parse({ ...account, website }).website;
}

function websiteError(website: unknown) {
  const result = accountCreateSchema.safeParse({ ...account, website });
  return result.success ? undefined : result.error.issues[0]?.message;
}

describe("an Account's Website", () => {
  it("keeps an http or https address as given", () => {
    expect(websiteOf("https://www.wellsfargo.com")).toBe("https://www.wellsfargo.com");
    expect(websiteOf("http://bank.example.com/login")).toBe("http://bank.example.com/login");
  });

  it("adds https:// to an address without a scheme", () => {
    expect(websiteOf("wellsfargo.com")).toBe("https://wellsfargo.com");
    expect(websiteOf("www.wellsfargo.com/login")).toBe("https://www.wellsfargo.com/login");
  });

  it("reads an address with a port, but no scheme, as a bare address", () => {
    expect(websiteOf("bank.example.com:8443/login")).toBe("https://bank.example.com:8443/login");
  });

  it("trims surrounding whitespace", () => {
    expect(websiteOf("  https://wellsfargo.com  ")).toBe("https://wellsfargo.com");
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    "mailto:x@y.z",
    "ftp://files.example.com",
    "not a url",
    "https://",
    "https:bank.example.com",
    "JAVASCRIPT:alert(1)",
    // Sign-in details are never kept, and a host before `@` misleads.
    "https://me:secret@bank.example.com",
    "bank.example.com@evil.example.com",
  ])("rejects %s", (website) => {
    expect(websiteError(website)).toBe("Enter a website address");
  });

  it("rejects an address over 2048 characters", () => {
    expect(websiteError(`https://example.com/${"a".repeat(2048)}`)).toBe("Enter a website address");
  });

  it("treats blank as no Website", () => {
    expect(websiteOf("")).toBeNull();
    expect(websiteOf("   ")).toBeNull();
    expect(websiteOf(undefined)).toBeUndefined();
  });

  it("clears on update with empty or null, and leaves it alone when not sent", () => {
    expect(accountUpdateSchema.parse({ website: "" })).toEqual({ website: null });
    expect(accountUpdateSchema.parse({ website: null })).toEqual({ website: null });
    expect(accountUpdateSchema.parse({ name: "Savings" })).toEqual({ name: "Savings" });
  });
});

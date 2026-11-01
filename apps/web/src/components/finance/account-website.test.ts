import { describe, expect, it } from "vitest";
import { websiteHost } from "./account-website";

describe("websiteHost", () => {
  it("shows the host of an Account's Website, without a leading www.", () => {
    expect(websiteHost("https://www.wellsfargo.com/login?next=home")).toBe("wellsfargo.com");
    expect(websiteHost("https://online.citi.com")).toBe("online.citi.com");
    expect(websiteHost("http://bank.example.com:8443/")).toBe("bank.example.com");
  });
});

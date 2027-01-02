// @vitest-environment jsdom
import type { SignInMethods as Methods } from "@adulting/api";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lastSignInMethodMessage } from "@/lib/social-providers";
import { SignInMethods } from "./sign-in-methods";

const { unlinkAccount, linkSocial, requestPasswordReset, refresh } = vi.hoisted(() => ({
  unlinkAccount: vi.fn(),
  linkSocial: vi.fn(),
  requestPasswordReset: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("@/lib/auth-client", () => ({ authClient: { unlinkAccount, linkSocial, requestPasswordReset } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: () => {}, replace: () => {} }) }));

afterEach(cleanup);
beforeEach(() => {
  unlinkAccount.mockReset();
  linkSocial.mockReset();
  requestPasswordReset.mockReset();
  refresh.mockReset();
});

const networkFailure = () => Promise.reject(new TypeError("Failed to fetch"));

const withPassword: Methods = {
  password: { id: "password-account", removable: true },
  connectedAccounts: [
    {
      id: "google-account",
      provider: "google",
      email: "ada@example.com",
      uses: ["sign-in"],
      connectedAt: new Date("2026-01-01"),
      removable: true,
    },
  ],
};

const withoutPassword: Methods = { ...withPassword, password: null };

function renderMethods(methods: Methods = withPassword) {
  render(<SignInMethods methods={methods} providers={["google", "microsoft"]} email="ada@example.com" />);
}

async function click(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

/** The Google account's Remove button comes before the password's. */
async function removeGoogle() {
  await act(async () => {
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]!);
  });
}

const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const alert = () => screen.getByRole("alert").textContent;

describe("SignInMethods", () => {
  it("frees the buttons and says so when removing a sign-in method fails on the network", async () => {
    unlinkAccount.mockImplementation(networkFailure);
    renderMethods();

    await removeGoogle();

    expect(alert()).toBe("Couldn't remove that sign-in method. Try again.");
    expect(button("Connect Microsoft").disabled).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each([
    ["FAILED_TO_UNLINK_LAST_ACCOUNT", lastSignInMethodMessage],
    ["SESSION_NOT_FRESH", "For your security, sign out and back in before removing a sign-in method."],
    [undefined, "Couldn't remove that sign-in method. Try again."],
  ])("explains a removal Better Auth refuses with %s", async (code, message) => {
    unlinkAccount.mockResolvedValue({ data: null, error: { status: 400, code, message: "Something technical" } });
    renderMethods();

    await removeGoogle();

    expect(alert()).toBe(message);
    expect(button("Connect Microsoft").disabled).toBe(false);
  });

  it("refreshes the page after removing a sign-in method", async () => {
    unlinkAccount.mockResolvedValue({ data: { status: true }, error: null });
    renderMethods();

    await removeGoogle();

    expect(unlinkAccount).toHaveBeenCalledWith({ accountId: "google-account" });
    expect(refresh).toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("frees the buttons and says so when connecting an account fails on the network", async () => {
    linkSocial.mockImplementation(networkFailure);
    renderMethods();

    await click("Connect Microsoft");

    expect(alert()).toBe("Couldn't connect that Google or Microsoft account. Try again.");
    expect(button("Connect Microsoft").disabled).toBe(false);
  });

  it("shows Better Auth's message when it refuses to connect an account", async () => {
    linkSocial.mockResolvedValue({ data: null, error: { status: 400, message: "Provider not found" } });
    renderMethods();

    await click("Connect Microsoft");

    expect(alert()).toBe("Provider not found");
    expect(button("Connect Microsoft").disabled).toBe(false);
  });

  it("stays pending while the browser goes to the provider to connect an account", async () => {
    linkSocial.mockResolvedValue({ data: { url: "https://login.example.com", redirect: true }, error: null });
    renderMethods();

    await click("Connect Microsoft");

    expect(button("Redirecting…").disabled).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("frees the button and says so when sending a set-password link fails on the network", async () => {
    requestPasswordReset.mockImplementation(networkFailure);
    renderMethods(withoutPassword);

    await click("Set a password");

    expect(alert()).toBe("Couldn't send the link. Try again.");
    expect(button("Set a password").disabled).toBe(false);
  });

  it("says where the set-password link went", async () => {
    requestPasswordReset.mockResolvedValue({ data: { status: true }, error: null });
    renderMethods(withoutPassword);

    await click("Set a password");

    expect(screen.getByText("We've sent a link to ada@example.com. Open it to set your password.")).toBeTruthy();
  });
});

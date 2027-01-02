// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SocialSignIn } from "./social-sign-in";

const { social } = vi.hoisted(() => ({ social: vi.fn() }));

vi.mock("@/lib/auth-client", () => ({ authClient: { signIn: { social } } }));

afterEach(cleanup);
beforeEach(() => {
  social.mockReset();
});

function renderButtons() {
  render(<SocialSignIn providers={["google", "microsoft"]} destination="/bills" />);
}

async function click(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

describe("SocialSignIn", () => {
  it("frees the buttons and says so when signing in fails on the network", async () => {
    social.mockImplementation(() => Promise.reject(new TypeError("Failed to fetch")));
    renderButtons();

    await click("Continue with Google");

    expect(screen.getByRole("alert").textContent).toBe("Couldn't continue with Google. Try again.");
    expect(button("Continue with Google").disabled).toBe(false);
    expect(button("Continue with Microsoft").disabled).toBe(false);
  });

  it("shows Better Auth's message when it refuses to sign in", async () => {
    social.mockResolvedValue({ data: null, error: { status: 400, message: "Provider not found" } });
    renderButtons();

    await click("Continue with Microsoft");

    expect(screen.getByRole("alert").textContent).toBe("Provider not found");
    expect(button("Continue with Microsoft").disabled).toBe(false);
  });

  it("clears the error when trying again", async () => {
    social.mockResolvedValueOnce({ data: null, error: { status: 500 } });
    renderButtons();
    await click("Continue with Google");
    expect(screen.getByRole("alert").textContent).toBe("Couldn't continue with Google. Try again.");

    social.mockResolvedValueOnce({ data: { url: "https://login.example.com", redirect: true }, error: null });
    await click("Continue with Google");

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("stays pending while the browser goes to the provider", async () => {
    social.mockResolvedValue({ data: { url: "https://login.example.com", redirect: true }, error: null });
    renderButtons();

    await click("Continue with Google");

    expect(social).toHaveBeenCalledWith({ provider: "google", callbackURL: "/bills", errorCallbackURL: "/sign-in" });
    expect(button("Redirecting…").disabled).toBe(true);
    expect(button("Continue with Microsoft").disabled).toBe(true);
  });
});

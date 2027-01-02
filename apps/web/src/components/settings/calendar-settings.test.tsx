// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarSettings } from "./calendar-settings";

const { linkSocial } = vi.hoisted(() => ({ linkSocial: vi.fn() }));

vi.mock("@/lib/auth-client", () => ({ authClient: { linkSocial } }));
vi.mock("@/lib/api-client", () => ({ getApiClient: () => ({}) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }) }));

afterEach(cleanup);
beforeEach(() => {
  linkSocial.mockReset();
});

function renderSettings() {
  render(
    <CalendarSettings
      connections={{ accounts: [], defaultCalendar: null }}
      providers={["google", "microsoft"]}
      justConnected={false}
      canConnect
    />,
  );
}

async function click(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

describe("CalendarSettings", () => {
  it("frees the buttons and says so when connecting a calendar fails on the network", async () => {
    linkSocial.mockImplementation(() => Promise.reject(new TypeError("Failed to fetch")));
    renderSettings();

    await click("Connect Google Calendar");

    expect(screen.getByRole("alert").textContent).toBe("Couldn't connect Google Calendar. Try again.");
    expect(button("Connect Google Calendar").disabled).toBe(false);
    expect(button("Connect Outlook calendar").disabled).toBe(false);
  });

  it("shows Better Auth's message when it refuses to connect a calendar", async () => {
    linkSocial.mockResolvedValue({ data: null, error: { status: 400, message: "Provider not found" } });
    renderSettings();

    await click("Connect Outlook calendar");

    expect(screen.getByRole("alert").textContent).toBe("Provider not found");
    expect(button("Connect Outlook calendar").disabled).toBe(false);
  });

  it("stays pending while the browser goes to the provider to connect a calendar", async () => {
    linkSocial.mockResolvedValue({ data: { url: "https://login.example.com", redirect: true }, error: null });
    renderSettings();

    await click("Connect Google Calendar");

    expect(button("Redirecting…").disabled).toBe(true);
    expect(button("Connect Outlook calendar").disabled).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

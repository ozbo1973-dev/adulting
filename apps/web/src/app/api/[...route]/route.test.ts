import { createApp } from "@adulting/api";
import { describe, expect, it, vi } from "vitest";

// The handlers only reach the database and auth per request; loading the module needs neither.
vi.mock("server-only", () => ({}));
vi.mock("@/server/auth", () => ({ getAuth: vi.fn() }));
vi.mock("@/server/db", () => ({ getDb: vi.fn() }));
vi.mock("@/server/email", () => ({ getReminderMailer: vi.fn(), getInviteMail: vi.fn() }));
vi.mock("@/server/env", () => ({ getServerEnv: vi.fn() }));

describe("API route handler", () => {
  it("routes every HTTP method the API serves", async () => {
    const route: Record<string, unknown> = await import("./route");
    const app = createApp({ getDb: vi.fn(), getAuth: vi.fn() } as never);
    // Next answers 405 itself for a method this module doesn't export, before the API sees it.
    const served = new Set(app.routes.map((r) => r.method).filter((method) => method !== "ALL"));

    expect(served.size).toBeGreaterThan(0);
    for (const method of served) expect(route[method], method).toBeTypeOf("function");
  });
});

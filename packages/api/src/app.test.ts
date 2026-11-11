import { createTestDb } from "@adulting/database/testing";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { unsentInviteMail } from "./test-helpers";

// Health is public, so it must answer without ever resolving auth.
const getAuth = () => {
  throw new Error("health must not need auth");
};

describe("GET /api/v1/health", () => {
  it("reports ok when the database answers", async () => {
    const db = await createTestDb();
    const app = createApp({ getDb: () => db, getAuth, getInviteMail: unsentInviteMail });

    const res = await app.request("/api/v1/health");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", database: "ok" });
  });

  it("reports 503 without leaking the error when the database is unreachable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const app = createApp({
      getDb: () => {
        throw new Error("connect ECONNREFUSED postgres://secret@db");
      },
      getAuth,
      getInviteMail: unsentInviteMail,
    });

    const res = await app.request("/api/v1/health");

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ status: "error", database: "unreachable" });
  });
});

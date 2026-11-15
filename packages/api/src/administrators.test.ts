import { schema } from "@adulting/database";
import { describe, expect, it } from "vitest";
import { createAdministrator } from "./administrators";
import { cookiesFrom, post, testApp } from "./test-helpers";

const administrator = { name: "Ada", email: "ada@adulting.example", password: "a long admin password" };

/** Creates an Administrator as the developer script does, and signs them in. */
async function signInAsAdministrator(t: Awaited<ReturnType<typeof testApp>>) {
  await createAdministrator(t.auth, administrator);
  const res = await post(t.app, "/api/auth/sign-in/email", { email: administrator.email, password: administrator.password });
  return { status: res.status, cookie: cookiesFrom(res) };
}

describe("the developer script's Administrator", () => {
  it("can sign in with their email and password", async () => {
    const t = await testApp();

    const { status, cookie } = await signInAsAdministrator(t);

    expect(status).toBe(200);
    expect(await t.get("/api/v1/admin", cookie)).toMatchObject({ name: "Ada", email: "ada@adulting.example" });
  });

  it("is never given a Household, at sign-up or on any request", async () => {
    const t = await testApp();
    const { cookie } = await signInAsAdministrator(t);

    await t.request("GET", "/api/v1/admin", cookie);
    await t.request("GET", "/api/v1/me", cookie);
    await t.request("GET", "/api/v1/dashboard", cookie);
    await t.request("GET", "/api/v1/household", cookie);

    expect(await t.db.select().from(schema.householdMember)).toEqual([]);
    expect(await t.db.select().from(schema.household)).toEqual([]);
  });

  it("is refused by every Household-scoped route", async () => {
    const t = await testApp();
    const { cookie } = await signInAsAdministrator(t);
    const isOutsideHouseholds = (path: string) =>
      ["/api/v1/health", "/api/v1/reminder-sweep"].includes(path) || path.startsWith("/api/v1/admin");
    const routes = t.app.routes.filter(
      ({ method, path }) => method !== "ALL" && path.startsWith("/api/v1/") && !isOutsideHouseholds(path),
    );

    // A floor, so a change to how routes are listed can't pass this by finding none.
    expect(routes.length).toBeGreaterThan(50);
    for (const { method, path } of routes) {
      const url = path.replace(/:\w+/g, "00000000-0000-4000-8000-000000000000");
      const res = await t.request(method, url, cookie, method === "GET" ? undefined : {});
      expect(res.status, `${method} ${path}`).toBe(403);
    }
  });

  it("refuses an email a user already has, leaving that user as they were", async () => {
    const t = await testApp();
    const user = await t.signUp("Avery", "avery@example.com");

    await expect(createAdministrator(t.auth, { ...administrator, email: "Avery@Example.com" })).rejects.toThrow(
      "avery@example.com is already a user's email. An Administrator needs an email no user has.",
    );

    expect(await t.db.select({ role: schema.user.role }).from(schema.user)).toEqual([{ role: "user" }]);
    expect(await t.get("/api/v1/me", user.cookie)).toMatchObject({ email: "avery@example.com" });
  });

  it("refuses a password shorter than a user's could be", async () => {
    const t = await testApp();

    await expect(createAdministrator(t.auth, { ...administrator, password: "too short" })).rejects.toThrow();
  });
});

describe("the admin area's API", () => {
  it("refuses a regular user", async () => {
    const t = await testApp();
    const user = await t.signUp("Avery", "avery@example.com");

    const res = await t.request("GET", "/api/v1/admin", user.cookie);

    expect(res.status).toBe(403);
  });

  it("refuses anyone not signed in", async () => {
    const t = await testApp();

    const res = await t.app.request("/api/v1/admin");

    expect(res.status).toBe(401);
  });
});

describe("Better Auth's admin plugin", () => {
  it("answers no HTTP request, even an Administrator's, so users are only managed through our own code", async () => {
    const t = await testApp();
    const user = await t.signUp("Avery", "avery@example.com");
    const { cookie } = await signInAsAdministrator(t);

    const removed = await t.request("POST", "/api/auth/admin/remove-user", cookie, { userId: user.id });
    const promoted = await t.request("POST", "/api/auth/admin/set-role", cookie, { userId: user.id, role: "admin" });

    expect(removed.status).toBe(404);
    expect(promoted.status).toBe(404);
    expect(await t.get("/api/v1/me", user.cookie)).toMatchObject({ email: "avery@example.com" });
  });
});

describe("an Administrator's email", () => {
  const signInWith = (t: Awaited<ReturnType<typeof testApp>>, password: string) =>
    post(t.app, "/api/auth/sign-in/email", { email: administrator.email, password });

  it("can't be signed up with: no user is made, nothing is sent, and only the Administrator's password works", async () => {
    const t = await testApp();
    await createAdministrator(t.auth, administrator);

    await post(t.app, "/api/auth/sign-up/email", { name: "Mallory", email: "ADA@adulting.example", password: "correct horse battery" });

    expect(await t.db.select({ email: schema.user.email }).from(schema.user)).toEqual([{ email: "ada@adulting.example" }]);
    expect(await t.db.select().from(schema.household)).toEqual([]);
    expect(t.outbox).toEqual([]);
    expect((await signInWith(t, "correct horse battery")).status).toBe(401);
    expect((await signInWith(t, administrator.password)).status).toBe(200);
  });

  it("can't be invited as a Partner", async () => {
    const t = await testApp();
    await createAdministrator(t.auth, administrator);
    const owner = await t.signUp("Avery", "avery@example.com");
    const sentBefore = t.outbox.length;

    const res = await t.request("POST", "/api/v1/household/invites", owner.cookie, { email: "Ada@Adulting.example" });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "administrator_email", message: "That email belongs to an Administrator of Adulting, so it can't be invited." });
    expect(await t.db.select().from(schema.householdInvite)).toEqual([]);
    expect(t.outbox.length).toBe(sentBefore);
  });
});

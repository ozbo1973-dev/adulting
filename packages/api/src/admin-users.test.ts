import { describe, expect, it } from "vitest";
import type { AdminUser } from "./admin-users";
import { createAdministrator } from "./administrators";
import { cookiesFrom, post, testApp } from "./test-helpers";

type TestApp = Awaited<ReturnType<typeof testApp>>;

const administrator = { name: "Ada", email: "ada@adulting.example", password: "a long admin password" };

/** Creates an Administrator as the developer script does, and signs them in. */
async function signInAsAdministrator(t: TestApp) {
  await createAdministrator(t.auth, administrator);
  const res = await post(t.app, "/api/auth/sign-in/email", { email: administrator.email, password: administrator.password });
  return cookiesFrom(res);
}

/** Signs a user up server-side, without signing them in: Better Auth rate-limits sign-ins over HTTP. */
async function addUser(t: TestApp, name: string, email: string) {
  await t.auth.api.signUpEmail({ body: { name, email, password: "correct horse battery" } });
}

async function listUsers(t: TestApp, cookie: string, search?: string) {
  const query = search === undefined ? "" : `?search=${encodeURIComponent(search)}`;
  const res = await t.request("GET", `/api/v1/admin/users${query}`, cookie);
  expect(res.status).toBe(200);
  return ((await res.json()) as { users: AdminUser[] }).users;
}

describe("the admin Users list", () => {
  it("lists every user with their Household and role, when they joined and last signed in", async () => {
    const t = await testApp();
    const before = Date.now();
    const owner = await t.signUp("Avery", "avery@example.com");
    const partner = await t.signUp("Blake", "blake@example.com");
    await t.joinHousehold(owner, partner);
    const cookie = await signInAsAdministrator(t);

    const users = await listUsers(t, cookie);

    expect(users).toHaveLength(2);
    const [avery, blake] = users;
    expect(avery).toMatchObject({ id: owner.id, name: "Avery", email: "avery@example.com", role: "owner" });
    expect(blake).toMatchObject({ id: partner.id, name: "Blake", email: "blake@example.com", role: "partner" });
    expect(blake!.household).toEqual(avery!.household);
    expect(avery!.household).toMatchObject({ ownerName: "Avery" });
    for (const user of users) {
      expect(new Date(user.joinedAt).getTime()).toBeGreaterThanOrEqual(before - 1000);
      expect(new Date(user.lastSignedInAt!).getTime()).toBeGreaterThanOrEqual(new Date(user.joinedAt).getTime());
    }
  });

  it("keeps a user's last sign-in after they sign out", async () => {
    const t = await testApp();
    const avery = await t.signUp("Avery", "avery@example.com");
    await t.request("POST", "/api/auth/sign-out", avery.cookie, {});
    const cookie = await signInAsAdministrator(t);

    const [user] = await listUsers(t, cookie);

    expect(user!.lastSignedInAt).not.toBeNull();
  });

  it("leaves Administrators out", async () => {
    const t = await testApp();
    await t.signUp("Avery", "avery@example.com");
    const cookie = await signInAsAdministrator(t);

    const users = await listUsers(t, cookie);

    expect(users.map((user) => user.email)).toEqual(["avery@example.com"]);
  });

  it("filters by name or email when searched, ignoring case", async () => {
    const t = await testApp();
    await addUser(t, "Avery Stone", "avery@example.com");
    await addUser(t, "Blake", "blake@stone.example");
    await addUser(t, "Casey", "casey@example.com");
    const cookie = await signInAsAdministrator(t);

    const byName = await listUsers(t, cookie, "aVeRy");
    const byEither = await listUsers(t, cookie, "stone");
    const blank = await listUsers(t, cookie, "  ");

    expect(byName.map((user) => user.name)).toEqual(["Avery Stone"]);
    expect(byEither.map((user) => user.name)).toEqual(["Avery Stone", "Blake"]);
    expect(blank).toHaveLength(3);
  });

  it("treats a search's wildcards as plain text", async () => {
    const t = await testApp();
    await t.signUp("Avery", "avery@example.com");
    const cookie = await signInAsAdministrator(t);

    expect(await listUsers(t, cookie, "%")).toEqual([]);
    expect(await listUsers(t, cookie, "_")).toEqual([]);
  });

  it("is refused to a regular user and to anyone not signed in", async () => {
    const t = await testApp();
    const user = await t.signUp("Avery", "avery@example.com");

    const asUser = await t.request("GET", "/api/v1/admin/users", user.cookie);
    const signedOut = await t.app.request("/api/v1/admin/users");

    expect(asUser.status).toBe(403);
    expect(signedOut.status).toBe(401);
  });
});

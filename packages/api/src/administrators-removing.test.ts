import { describe, expect, it } from "vitest";
import { createAdministrator, removeAdministrator, type ListedAdministrator } from "./administrators";
import { loggedActions, signInAsAdministrator, signInWithPassword } from "./administrator-test-helpers";
import { cookiesFrom, testApp } from "./test-helpers";

type TestApp = Awaited<ReturnType<typeof testApp>>;

const grace = { name: "Grace", email: "grace@adulting.example", password: "grace's long admin password" };

function remove(t: TestApp, cookie: string, administratorId: string, email: string) {
  return t.request("POST", `/api/v1/admin/administrators/${administratorId}/remove`, cookie, { email });
}

async function expectEmailMismatch(res: Response) {
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({
    error: "email_mismatch",
    message: "Type the Administrator's email exactly as shown to confirm.",
  });
}

async function listAdministrators(t: TestApp, cookie: string) {
  const res = await t.request("GET", "/api/v1/admin/administrators", cookie);
  expect(res.status).toBe(200);
  return ((await res.json()) as { administrators: ListedAdministrator[] }).administrators;
}

describe("removing an Administrator", () => {
  it("ends their sessions, and they can't sign in again", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);
    const { id } = await createAdministrator(t.auth, grace);
    const gracesSession = cookiesFrom(await signInWithPassword(t, grace));

    const removed = await remove(t, ada.cookie, id, grace.email);

    expect(removed.status).toBe(204);
    expect((await listAdministrators(t, ada.cookie)).map((administrator) => administrator.email)).toEqual([ada.email]);
    const session = await t.request("GET", "/api/auth/get-session", gracesSession);
    expect(await session.json()).toBeNull();
    expect((await signInWithPassword(t, grace)).status).toBe(401);
  });

  it("ends a Support Access session they're using", async () => {
    const t = await testApp();
    const avery = await t.signUp("Avery", "avery@example.com");
    await t.request("POST", "/api/v1/support-access", avery.cookie, {});
    const ada = await signInAsAdministrator(t);
    const removing = await signInAsAdministrator(t, grace);
    const viewing = cookiesFrom(
      await t.request("POST", `/api/v1/admin/users/${avery.id}/support-access-session`, removing.cookie, {}),
    );
    expect((await t.request("GET", "/api/v1/me", viewing)).status).toBe(200);

    await remove(t, ada.cookie, removing.id, removing.email);

    expect((await t.request("GET", "/api/v1/me", viewing)).status).toBe(401);
  });

  it("is recorded in the Action log", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);
    const { id } = await createAdministrator(t.auth, grace);

    await remove(t, ada.cookie, id, grace.email);

    expect(await loggedActions(t, ada.cookie)).toMatchObject([
      { administratorEmail: ada.email, action: "removed_administrator", subject: grace.email },
    ]);
  });

  it("refuses an email that isn't theirs, removing no one and recording nothing", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);
    const { id } = await createAdministrator(t.auth, grace);

    for (const typed of ["", "grace@adulting", ada.email]) {
      await expectEmailMismatch(await remove(t, ada.cookie, id, typed));
    }

    expect((await listAdministrators(t, ada.cookie)).map((administrator) => administrator.email)).toContain(
      grace.email,
    );
    expect((await loggedActions(t, ada.cookie)).filter((entry) => entry.action === "removed_administrator")).toEqual(
      [],
    );
    expect((await signInWithPassword(t, grace)).status).toBe(200);
  });

  it("refuses their email when it differs in case, removing no one", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);
    const { id } = await createAdministrator(t.auth, grace);

    await expectEmailMismatch(await remove(t, ada.cookie, id, "Grace@Adulting.example"));

    expect((await listAdministrators(t, ada.cookie)).map((administrator) => administrator.email)).toContain(
      grace.email,
    );
  });

  it("accepts their email with spaces around it", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);
    const { id } = await createAdministrator(t.auth, grace);

    expect((await remove(t, ada.cookie, id, `  ${grace.email} `)).status).toBe(204);
  });

  it("refuses to remove the last Administrator", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);

    const removed = await remove(t, ada.cookie, ada.id, ada.email);

    expect(removed.status).toBe(409);
    expect(await removed.json()).toMatchObject({ error: "last_administrator" });
    expect((await t.request("GET", "/api/v1/admin", ada.cookie)).status).toBe(200);
  });

  it("answers 404 for someone who isn't an Administrator", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);
    await createAdministrator(t.auth, grace);
    const avery = await t.signUp("Avery", "avery@example.com");

    expect((await remove(t, ada.cookie, avery.id, avery.email)).status).toBe(404);
    expect((await remove(t, ada.cookie, "nobody", "nobody@example.com")).status).toBe(404);
    expect((await t.signIn("avery@example.com")).id).toBe(avery.id);
  });

  it("leaves one Administrator when the last two remove each other at once", async () => {
    const t = await testApp();
    const ada = await createAdministrator(t.auth, {
      name: "Ada",
      email: "ada@adulting.example",
      password: "a long admin password",
    });
    const graceUser = await createAdministrator(t.auth, grace);

    const results = await Promise.all([
      removeAdministrator(t.db, { id: ada.id, email: ada.email }, graceUser.id, { email: graceUser.email }),
      removeAdministrator(t.db, { id: graceUser.id, email: graceUser.email }, ada.id, { email: ada.email }),
    ]);

    expect(results).toEqual([{ removed: true }, { error: "last_administrator" }]);
    expect((await signInWithPassword(t, { email: ada.email, password: "a long admin password" })).status).toBe(200);
  });
});

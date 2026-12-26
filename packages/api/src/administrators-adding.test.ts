import { describe, expect, it } from "vitest";
import type { ListedAdministrator } from "./administrators";
import { setUpTotp, signInAsAdministrator, signInWithPassword } from "./administrator-test-helpers";
import { cookiesFrom, linkIn, post, testApp } from "./test-helpers";

type TestApp = Awaited<ReturnType<typeof testApp>>;

const newAdministrator = { name: "Grace", email: "grace@adulting.example" };

function addAdministrator(t: TestApp, cookie: string, body: { name: string; email: string }) {
  return t.request("POST", "/api/v1/admin/administrators", cookie, body);
}

async function listAdministrators(t: TestApp, cookie: string) {
  const res = await t.request("GET", "/api/v1/admin/administrators", cookie);
  expect(res.status).toBe(200);
  return ((await res.json()) as { administrators: ListedAdministrator[] }).administrators;
}

describe("adding an Administrator", () => {
  it("lists them with the others, and emails them a link to set a password", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);

    const added = await addAdministrator(t, ada.cookie, newAdministrator);

    expect(added.status).toBe(201);
    const administrators = await listAdministrators(t, ada.cookie);
    expect(administrators.map(({ name, email }) => ({ name, email }))).toEqual([
      { name: "Ada", email: "ada@adulting.example" },
      { name: "Grace", email: "grace@adulting.example" },
    ]);
    expect(administrators.map((administrator) => administrator.twoFactorEnabled)).toEqual([true, false]);
    const email = t.outbox.at(-1)!;
    expect(email.to).toBe("grace@adulting.example");
    expect(email.text).toContain("Administrator");
    expect(linkIn(email)).toMatch(/^\/api\/auth\/reset-password\//);
  });

  it("lets the new Administrator set a password, sign in, and set up TOTP before using the admin area", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);
    await addAdministrator(t, ada.cookie, newAdministrator);

    // The link checks its token, then sends them on to the set-password page with it.
    const opened = await t.app.request(linkIn(t.outbox.at(-1)));
    const token = new URL(opened.headers.get("location")!, "http://localhost").searchParams.get("token");
    const password = "grace's own long password";
    const set = await post(t.app, "/api/auth/reset-password", { newPassword: password, token });
    expect(set.status).toBe(200);

    const signedIn = await signInWithPassword(t, { email: newAdministrator.email, password });
    expect(signedIn.status).toBe(200);
    const beforeTotp = await t.request("GET", "/api/v1/admin", cookiesFrom(signedIn));
    expect(beforeTotp.status).toBe(403);
    const { cookie } = await setUpTotp(t, cookiesFrom(signedIn), password);
    const afterTotp = await t.request("GET", "/api/v1/admin", cookie);
    expect(afterTotp.status).toBe(200);
    expect(await afterTotp.json()).toMatchObject(newAdministrator);
  });

  it("is refused for a user's email, in any case, and for an Administrator's", async () => {
    const t = await testApp();
    await t.auth.api.signUpEmail({
      body: { name: "Avery", email: "avery@example.com", password: "correct horse battery" },
    });
    const ada = await signInAsAdministrator(t);
    const sent = t.outbox.length;

    const asUsers = await addAdministrator(t, ada.cookie, { name: "Avery", email: "AVERY@example.com" });
    const asAdministrators = await addAdministrator(t, ada.cookie, { name: "Ada", email: ada.email });

    expect(asUsers.status).toBe(409);
    expect(await asUsers.json()).toMatchObject({ error: "user_email" });
    expect(asAdministrators.status).toBe(409);
    expect(await asAdministrators.json()).toMatchObject({ error: "administrator_email" });
    expect((await listAdministrators(t, ada.cookie)).map((administrator) => administrator.email)).toEqual([ada.email]);
    expect(t.outbox).toHaveLength(sent);
  });

  it("is for Administrators only", async () => {
    const t = await testApp();
    const user = await t.signUp("Avery", "avery@example.com");

    const res = await addAdministrator(t, user.cookie, newAdministrator);

    expect(res.status).toBe(403);
  });
});

import { describe, expect, it } from "vitest";
import type { LoggedAction } from "./action-log";
import { setUpTotp, signInAsAdministrator, signInWithPassword, testAdministrator } from "./administrator-test-helpers";
import { resetAdministratorTwoFactorByEmail } from "./administrator-two-factor-reset";
import { cookiesFrom, testApp } from "./test-helpers";

type TestApp = Awaited<ReturnType<typeof testApp>>;

const grace = { name: "Grace", email: "grace@adulting.example", password: "grace's own long password" };

function resetTwoFactor(t: TestApp, cookie: string, administratorId: string) {
  return t.request("POST", `/api/v1/admin/administrators/${administratorId}/reset-two-factor`, cookie);
}

async function actionLog(t: TestApp, cookie: string) {
  const res = await t.request("GET", "/api/v1/admin/actions", cookie);
  return ((await res.json()) as { actions: LoggedAction[] }).actions;
}

/** Signs `administrator` in with their password, expecting no code to be asked for, then sets up TOTP again. */
async function expectTotpSetUpAgain(t: TestApp, administrator: { email: string; password: string }) {
  const signedIn = await signInWithPassword(t, administrator);
  expect(signedIn.status).toBe(200);
  expect(await signedIn.json()).not.toHaveProperty("twoFactorRedirect");
  const beforeTotp = await t.request("GET", "/api/v1/admin", cookiesFrom(signedIn));
  expect(beforeTotp.status).toBe(403);
  expect(await beforeTotp.json()).toMatchObject({ error: "two_factor_setup_required" });
  const { cookie } = await setUpTotp(t, cookiesFrom(signedIn), administrator.password);
  expect((await t.request("GET", "/api/v1/admin", cookie)).status).toBe(200);
}

describe("resetting another Administrator's 2FA", () => {
  it("signs them out, and makes them set up TOTP again at their next sign-in", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);
    const locked = await signInAsAdministrator(t, grace);

    const res = await resetTwoFactor(t, ada.cookie, locked.id);

    expect(res.status).toBe(204);
    expect((await t.request("GET", "/api/v1/admin", locked.cookie)).status).toBe(401);
    await expectTotpSetUpAgain(t, grace);
  });

  it("ends a Support Access session they're using", async () => {
    const t = await testApp();
    const avery = await t.signUp("Avery", "avery@example.com");
    await t.request("POST", "/api/v1/support-access", avery.cookie, {});
    const ada = await signInAsAdministrator(t);
    const locked = await signInAsAdministrator(t, grace);
    const viewing = cookiesFrom(await t.request("POST", `/api/v1/admin/users/${avery.id}/support-access-session`, locked.cookie, {}));
    expect((await t.request("GET", "/api/v1/me", viewing)).status).toBe(200);

    await resetTwoFactor(t, ada.cookie, locked.id);

    expect((await t.request("GET", "/api/v1/me", viewing)).status).toBe(401);
  });

  it("is recorded in the Action log", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);
    const locked = await signInAsAdministrator(t, grace);

    await resetTwoFactor(t, ada.cookie, locked.id);

    const [entry] = await actionLog(t, ada.cookie);
    expect(entry).toMatchObject({ administratorEmail: ada.email, action: "reset_two_factor", subject: grace.email });
  });

  it("is refused for their own 2FA, which stays on", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);

    const res = await resetTwoFactor(t, ada.cookie, ada.id);

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "own_two_factor" });
    expect((await t.request("GET", "/api/v1/admin", ada.cookie)).status).toBe(200);
    expect(await actionLog(t, ada.cookie)).toEqual([]);
  });

  it("is a 404 for a user who isn't an Administrator, and leaves them signed in", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);
    const user = await t.signUp("Avery", "avery@example.com");

    const res = await resetTwoFactor(t, ada.cookie, user.id);

    expect(res.status).toBe(404);
    expect((await t.request("GET", "/api/v1/me", user.cookie)).status).toBe(200);
  });

  it("is for Administrators only", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);
    const user = await t.signUp("Avery", "avery@example.com");

    expect((await resetTwoFactor(t, user.cookie, ada.id)).status).toBe(403);
  });
});

describe("the developer script's 2FA reset", () => {
  it("resets the only Administrator's 2FA, by email in any case, so they set up TOTP again", async () => {
    const t = await testApp();
    const ada = await signInAsAdministrator(t);

    const reset = await resetAdministratorTwoFactorByEmail(t.db, "ADA@adulting.example");

    expect(reset).toEqual({ id: ada.id, email: ada.email });
    expect((await t.request("GET", "/api/v1/admin", ada.cookie)).status).toBe(401);
    await expectTotpSetUpAgain(t, testAdministrator);
  });

  it("refuses an email that isn't an Administrator's", async () => {
    const t = await testApp();
    const user = await t.signUp("Avery", "avery@example.com");

    expect(await resetAdministratorTwoFactorByEmail(t.db, user.email)).toBeNull();
    expect((await t.request("GET", "/api/v1/me", user.cookie)).status).toBe(200);
  });
});

import { describe, expect, it } from "vitest";
import { setUpTotp, signInWithPassword, testAdministrator, totpCode } from "./administrator-test-helpers";
import { createAdministrator } from "./administrators";
import { cookiesFrom, post, testApp } from "./test-helpers";

type T = Awaited<ReturnType<typeof testApp>>;

/** An Administrator who has set up TOTP, now signed out. Returns their secret. */
async function administratorWithTotp(t: T) {
  await createAdministrator(t.auth, testAdministrator);
  const { secret } = await setUpTotp(t, cookiesFrom(await signInWithPassword(t)));
  return secret;
}

describe("an Administrator without TOTP", () => {
  it("can't reach the admin area until they've set it up", async () => {
    const t = await testApp();
    await createAdministrator(t.auth, testAdministrator);
    const cookie = cookiesFrom(await signInWithPassword(t));

    const before = await t.request("GET", "/api/v1/admin", cookie);
    const setUp = await setUpTotp(t, cookie);
    const after = await t.request("GET", "/api/v1/admin", setUp.cookie);

    expect(before.status).toBe(403);
    expect(await before.json()).toEqual({ error: "two_factor_setup_required" });
    expect(setUp.status).toBe(200);
    expect(after.status).toBe(200);
  });
});

describe("an Administrator with TOTP", () => {
  it("isn't signed in by their password alone", async () => {
    const t = await testApp();
    await administratorWithTotp(t);

    const res = await signInWithPassword(t);

    expect(await res.json()).toMatchObject({ twoFactorRedirect: true });
    expect((await t.request("GET", "/api/v1/admin", cookiesFrom(res))).status).toBe(401);
  });

  it("is signed in by a valid code, and not by a wrong one", async () => {
    const t = await testApp();
    const secret = await administratorWithTotp(t);
    const challenge = cookiesFrom(await signInWithPassword(t));

    const wrong = await t.request("POST", "/api/auth/two-factor/verify-totp", challenge, { code: "000000" });
    const right = await t.request("POST", "/api/auth/two-factor/verify-totp", challenge, {
      code: await totpCode(t, secret),
    });

    expect(wrong.status).toBe(401);
    expect(right.status).toBe(200);
    expect((await t.request("GET", "/api/v1/admin", cookiesFrom(right))).status).toBe(200);
  });

  it("is asked for a code at every sign-in, even from a device they asked to trust", async () => {
    const t = await testApp();
    const secret = await administratorWithTotp(t);
    const challenge = cookiesFrom(await signInWithPassword(t));
    const verified = await t.request("POST", "/api/auth/two-factor/verify-totp", challenge, {
      code: await totpCode(t, secret),
      trustDevice: true,
    });

    const again = await post(
      t.app,
      "/api/auth/sign-in/email",
      { email: testAdministrator.email, password: testAdministrator.password },
      { cookie: cookiesFrom(verified) },
    );

    expect(await again.json()).toMatchObject({ twoFactorRedirect: true });
  });
});

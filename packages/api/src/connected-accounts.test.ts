import { schema } from "@adulting/database";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAdministrator } from "./administrators";
import type { SignInMethods } from "./connected-accounts";
import type { Email } from "./email";
import { householdOf } from "./households";
import { cookiesFrom, linkIn, origin, post, testApp } from "./test-helpers";

type Provider = "google" | "microsoft";

/** Claims the fake provider puts in the id token it hands back from its token endpoint. */
type Identity = Record<string, unknown> & { email: string };

const tokenEndpoints: Record<Provider, string> = {
  google: "https://oauth2.googleapis.com/token",
  microsoft: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
};

/** Microsoft's tenant id for personal (consumer) accounts. */
const personalTenant = "9188040d-6c67-4c5b-b112-36a304b66dad";

const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** Stands in for Google and Microsoft: each token request answers as whoever signs in next. */
function fakeProviders() {
  const next: Partial<Record<Provider, Identity>> = {};
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const provider = (Object.keys(tokenEndpoints) as Provider[]).find((p) => tokenEndpoints[p] === url);
    const identity = provider && next[provider];
    if (!identity) return new Response("not found", { status: 404 });
    // Like the real providers, a refresh answers with new tokens but no new id token.
    const refreshing = new URLSearchParams(String(init?.body)).get("grant_type") === "refresh_token";
    return Response.json({
      access_token: `${provider}-${refreshing ? "refreshed" : "access"}-token`,
      refresh_token: `${provider}-refresh-token`,
      ...(!refreshing && { id_token: `${base64url({ alg: "RS256" })}.${base64url(identity)}.signature` }),
      expires_in: 3600,
      token_type: "Bearer",
    });
  });
  return {
    willSignInAs(provider: Provider, identity: Identity) {
      next[provider] = identity;
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

async function setup() {
  const { app, auth, db, outbox } = await testApp({
    auth: {
      socialProviders: {
        google: { clientId: "google-client", clientSecret: "google-secret" },
        microsoft: { clientId: "microsoft-client", clientSecret: "microsoft-secret" },
      },
    },
  });
  return { app, auth, db, outbox, providers: fakeProviders() };
}

type App = Awaited<ReturnType<typeof setup>>["app"];

async function signInWith(app: App, provider: Provider) {
  const start = await post(app, "/api/auth/sign-in/social", {
    provider,
    callbackURL: "/",
    errorCallbackURL: "/sign-in",
  });
  const { url } = (await start.json()) as { url: string };
  const state = new URL(url).searchParams.get("state");
  return app.request(`/api/auth/callback/${provider}?code=fake-code&state=${state}`, {
    headers: { cookie: cookiesFrom(start) },
  });
}

/** The error code a failed sign-in or link redirects back with. */
function errorFrom(res: Response) {
  return new URL(res.headers.get("location") ?? "", origin).searchParams.get("error");
}

function me(app: App, cookie: string) {
  return app.request("/api/v1/me", { headers: { cookie } });
}

const googleUser = { sub: "google-123", email: "avery@gmail.com", email_verified: true, name: "Avery" };

describe("Sign in with Google", () => {
  it("creates a signed-in user with no verification email", async () => {
    const { app, outbox, providers } = await setup();
    providers.willSignInAs("google", googleUser);

    const callback = await signInWith(app, "google");
    const res = await me(app, cookiesFrom(callback));

    expect(callback.headers.get("location")).toBe("/");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ name: "Avery", email: "avery@gmail.com" });
    expect(outbox).toEqual([]);
  });

  it("creates a Household with the new user as its Owner", async () => {
    const { app, db, providers } = await setup();
    providers.willSignInAs("google", googleUser);

    await signInWith(app, "google");

    const [user] = await db.select().from(schema.user).where(eq(schema.user.email, googleUser.email));
    expect(await householdOf(db, user!.id)).toEqual({ id: expect.any(String), role: "owner" });
  });
});

describe("automatic linking", () => {
  const password = "correct horse battery";

  async function signUp(app: App, outbox: Email[], { verify }: { verify: boolean }) {
    await post(app, "/api/auth/sign-up/email", { name: "Avery", email: googleUser.email, password });
    if (verify) await app.request(linkIn(outbox.at(-1)));
  }

  it("links a Google sign-in to the existing user with the same verified email", async () => {
    const { app, outbox, providers } = await setup();
    await signUp(app, outbox, { verify: true });
    const withPassword = await post(app, "/api/auth/sign-in/email", { email: googleUser.email, password });
    providers.willSignInAs("google", googleUser);

    const withGoogle = await signInWith(app, "google");

    const passwordUser = await (await me(app, cookiesFrom(withPassword))).json();
    const googleSignedInUser = await (await me(app, cookiesFrom(withGoogle))).json();
    expect(googleSignedInUser).toEqual(passwordUser);
  });

  it("refuses to link onto an account whose email was never verified", async () => {
    const { app, outbox, providers } = await setup();
    await signUp(app, outbox, { verify: false });
    providers.willSignInAs("google", googleUser);

    const callback = await signInWith(app, "google");

    expect(errorFrom(callback)).toBe("account_not_linked");
    expect(cookiesFrom(callback)).not.toContain("session_token");
  });

  it("does not link a provider sign-in whose email the provider has not verified", async () => {
    const { app, outbox, providers } = await setup();
    await signUp(app, outbox, { verify: true });
    providers.willSignInAs("google", { ...googleUser, email_verified: false });

    const callback = await signInWith(app, "google");

    expect(errorFrom(callback)).toBe("account_not_linked");
    expect(cookiesFrom(callback)).not.toContain("session_token");
  });

  it("links a personal Microsoft account to the existing user with the same email", async () => {
    const { app, outbox, providers } = await setup();
    await signUp(app, outbox, { verify: true });
    const withPassword = await post(app, "/api/auth/sign-in/email", { email: googleUser.email, password });
    providers.willSignInAs("microsoft", { oid: "microsoft-456", tid: personalTenant, email: googleUser.email });

    const withMicrosoft = await signInWith(app, "microsoft");

    const passwordUser = await (await me(app, cookiesFrom(withPassword))).json();
    const microsoftSignedInUser = await (await me(app, cookiesFrom(withMicrosoft))).json();
    expect(microsoftSignedInUser).toEqual(passwordUser);
  });
});

describe("Sign in with Microsoft", () => {
  const microsoftUser = { oid: "microsoft-456", email: "avery@outlook.com", name: "Avery" };

  it("counts a personal Microsoft account's email as verified", async () => {
    const { app, outbox, providers } = await setup();
    providers.willSignInAs("microsoft", { ...microsoftUser, tid: personalTenant });

    const callback = await signInWith(app, "microsoft");
    const res = await me(app, cookiesFrom(callback));

    expect(res.status).toBe(200);
    expect(outbox).toEqual([]);
  });

  it("uses a personal account's sign-in name when its token has no email claim", async () => {
    const { app, providers } = await setup();
    providers.willSignInAs("microsoft", {
      oid: "microsoft-456",
      tid: personalTenant,
      preferred_username: "avery@outlook.com",
      name: "Avery",
    } as unknown as Identity);

    const callback = await signInWith(app, "microsoft");
    const res = await me(app, cookiesFrom(callback));

    expect(await res.json()).toMatchObject({ email: "avery@outlook.com" });
  });

  it("refuses a work or school account, whose email its organisation sets, saying why", async () => {
    const { app, outbox, providers } = await setup();
    providers.willSignInAs("microsoft", { ...microsoftUser, email: "avery@gmail.com", tid: "contoso-tenant" });

    const callback = await signInWith(app, "microsoft");
    const signUp = await post(app, "/api/auth/sign-up/email", {
      name: "Avery",
      email: "avery@gmail.com",
      password: "correct horse battery",
    });

    expect(errorFrom(callback)).toBe("work_school_microsoft_account");
    expect(cookiesFrom(callback)).not.toContain("session_token");
    // No user was created for that email, and nobody was emailed on the signer's behalf.
    expect(signUp.status).toBe(200);
    expect(outbox.map((email) => email.subject)).toEqual(["Verify your Adulting email"]);
  });
});

describe("OAuth tokens", () => {
  it("are encrypted at rest", async () => {
    const { app, auth, db, providers } = await setup();
    providers.willSignInAs("google", googleUser);

    await signInWith(app, "google");
    const [stored] = await db.select().from(schema.authAccount).where(eq(schema.authAccount.providerId, "google"));
    const usable = await auth.api.getAccessToken({ body: { accountId: stored!.id, userId: stored!.userId } });

    expect(stored?.accessToken).not.toContain("google-access-token");
    expect(stored?.refreshToken).not.toContain("google-refresh-token");
    expect(stored?.idToken).not.toContain(base64url(googleUser));
    expect(usable).toMatchObject({ accessToken: "google-access-token" });
  });

  it("stay readable after a refresh", async () => {
    const { app, auth, db, providers } = await setup();
    providers.willSignInAs("google", googleUser);
    const session = cookiesFrom(await signInWith(app, "google"));
    const [google] = await db.select().from(schema.authAccount).where(eq(schema.authAccount.providerId, "google"));

    const refresh = await auth.api.refreshToken({ body: { accountId: google!.id, userId: google!.userId } });

    expect(refresh).toMatchObject({ accessToken: "google-refreshed-token" });
    expect(await connectedAccounts(app, session)).toMatchObject({
      connectedAccounts: [{ provider: "google", email: "avery@gmail.com" }],
    });
  });

  it("are never handed out over HTTP, even to the user they belong to", async () => {
    const { app, providers } = await setup();
    providers.willSignInAs("google", googleUser);
    const session = cookiesFrom(await signInWith(app, "google"));
    const {
      connectedAccounts: [google],
    } = await connectedAccounts(app, session);

    for (const path of ["/api/auth/get-access-token", "/api/auth/refresh-token"]) {
      const res = await post(app, path, { accountId: google!.id }, { cookie: session });
      expect(res.status, path).toBe(404);
    }
  });
});

async function linkWith(app: App, provider: Provider, session: string) {
  const start = await post(
    app,
    "/api/auth/link-social",
    { provider, callbackURL: "/settings", errorCallbackURL: "/settings" },
    { cookie: session },
  );
  const { url } = (await start.json()) as { url: string };
  const state = new URL(url).searchParams.get("state");
  return app.request(`/api/auth/callback/${provider}?code=fake-code&state=${state}`, {
    headers: { cookie: `${session}; ${cookiesFrom(start)}` },
  });
}

async function connectedAccounts(app: App, session: string) {
  const res = await app.request("/api/v1/connected-accounts", { headers: { cookie: session } });
  return (await res.json()) as SignInMethods;
}

const personalMicrosoftUser = { oid: "microsoft-456", tid: personalTenant, email: "avery@outlook.com", name: "Avery" };

describe("Connected Accounts", () => {
  it("lists each one with its provider email and uses", async () => {
    const { app, providers } = await setup();
    providers.willSignInAs("google", googleUser);
    const session = cookiesFrom(await signInWith(app, "google"));

    expect(await connectedAccounts(app, session)).toMatchObject({
      password: null,
      connectedAccounts: [{ provider: "google", email: "avery@gmail.com", uses: ["sign-in"], removable: false }],
    });
  });

  it("links another provider from settings, even under a different email", async () => {
    const { app, providers } = await setup();
    providers.willSignInAs("google", googleUser);
    const session = cookiesFrom(await signInWith(app, "google"));
    providers.willSignInAs("microsoft", personalMicrosoftUser);

    const link = await linkWith(app, "microsoft", session);

    expect(link.headers.get("location")).toBe("/settings");
    expect(await connectedAccounts(app, session)).toMatchObject({
      connectedAccounts: [
        { provider: "google", email: "avery@gmail.com", removable: true },
        { provider: "microsoft", email: "avery@outlook.com", removable: true },
      ],
    });
  });

  it("counts a password as a sign-in method", async () => {
    const { app, outbox, providers } = await setup();
    const password = "correct horse battery";
    await post(app, "/api/auth/sign-up/email", { name: "Avery", email: googleUser.email, password });
    await app.request(linkIn(outbox.at(-1)));
    const session = cookiesFrom(await post(app, "/api/auth/sign-in/email", { email: googleUser.email, password }));

    const passwordOnly = await connectedAccounts(app, session);
    providers.willSignInAs("google", googleUser);
    await linkWith(app, "google", session);
    const withGoogle = await connectedAccounts(app, session);

    expect(passwordOnly).toMatchObject({ password: { removable: false }, connectedAccounts: [] });
    expect(withGoogle).toMatchObject({
      password: { removable: true },
      connectedAccounts: [{ provider: "google", removable: true }],
    });
  });

  it("are private to the signed-in user", async () => {
    const { app } = await setup();

    const res = await app.request("/api/v1/connected-accounts");

    expect(res.status).toBe(401);
  });
});

describe("unlinking a sign-in method", () => {
  function unlink(app: App, session: string, accountId: string) {
    return post(app, "/api/auth/unlink-account", { accountId }, { cookie: session });
  }

  it("removes a Connected Account while another sign-in method remains", async () => {
    const { app, providers } = await setup();
    providers.willSignInAs("google", googleUser);
    const session = cookiesFrom(await signInWith(app, "google"));
    providers.willSignInAs("microsoft", personalMicrosoftUser);
    await linkWith(app, "microsoft", session);
    const {
      connectedAccounts: [google],
    } = await connectedAccounts(app, session);

    const res = await unlink(app, session, google!.id);

    expect(res.status).toBe(200);
    expect(await connectedAccounts(app, session)).toMatchObject({
      connectedAccounts: [{ provider: "microsoft", removable: false }],
    });
  });

  it("refuses to remove the last remaining sign-in method", async () => {
    const { app, providers } = await setup();
    providers.willSignInAs("google", googleUser);
    const session = cookiesFrom(await signInWith(app, "google"));
    const {
      connectedAccounts: [google],
    } = await connectedAccounts(app, session);

    const res = await unlink(app, session, google!.id);

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "FAILED_TO_UNLINK_LAST_ACCOUNT" });
    expect(await connectedAccounts(app, session)).toMatchObject({ connectedAccounts: [{ provider: "google" }] });
  });

  it("refuses to remove a password that is the only sign-in method", async () => {
    const { app, outbox } = await setup();
    const password = "correct horse battery";
    await post(app, "/api/auth/sign-up/email", { name: "Avery", email: googleUser.email, password });
    await app.request(linkIn(outbox.at(-1)));
    const session = cookiesFrom(await post(app, "/api/auth/sign-in/email", { email: googleUser.email, password }));
    const methods = await connectedAccounts(app, session);

    const res = await unlink(app, session, methods.password!.id);

    expect(res.status).toBe(400);
  });
});

describe("an Administrator's email", () => {
  const administrator = { name: "Ada", email: "ada@adulting.example", password: "a long admin password" };

  it.each([
    ["google", { sub: "google-789", email: administrator.email, email_verified: true, name: "Ada" }],
    ["microsoft", { oid: "microsoft-789", tid: personalTenant, email: administrator.email, name: "Ada" }],
  ] as const)("can't be signed up or signed in with through %s", async (provider, identity) => {
    const { app, auth, db, providers } = await setup();
    await createAdministrator(auth, administrator);
    providers.willSignInAs(provider, identity);

    const callback = await signInWith(app, provider);

    expect(errorFrom(callback)).toBe("administrator_social_sign_in");
    expect(callback.headers.get("set-cookie") ?? "").not.toContain("session_token=");
    expect(await db.select({ email: schema.user.email }).from(schema.user)).toEqual([{ email: administrator.email }]);
    expect(await db.select().from(schema.authAccount).where(eq(schema.authAccount.providerId, provider))).toEqual([]);
    expect(await db.select().from(schema.household)).toEqual([]);
  });
});

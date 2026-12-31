import { schema } from "@adulting/database";
import { describe, expect, it } from "vitest";
import { signInAsAdministrator } from "./administrator-test-helpers";
import { betterAuthEndpoints, cookiesFrom, linkIn, testApp } from "./test-helpers";

type TestApp = Awaited<ReturnType<typeof testApp>>;

async function viewing(t: TestApp, as: "avery" | "blake" = "avery") {
  const avery = await t.signUp("Avery", "avery@example.com");
  const blake = await t.signUp("Blake", "blake@example.com");
  await t.joinHousehold(avery, blake);
  const viewed = as === "avery" ? avery : blake;
  await t.request("POST", "/api/v1/support-access", viewed.cookie, {});
  const administrator = await signInAsAdministrator(t);
  const started = await t.request(
    "POST",
    `/api/v1/admin/users/${viewed.id}/support-access-session`,
    administrator.cookie,
    {},
  );
  expect(started.status).toBe(200);
  return { avery, blake, viewing: cookiesFrom(started) };
}

async function expectRefused(res: Response) {
  expect(res.status).toBe(403);
  expect(await res.json()).toMatchObject({ error: "not_during_support_access" });
}

const householdPeople = async (t: TestApp, cookie: string) =>
  (await t.get<{ members: { email: string; role: string }[] }>("/api/v1/household", cookie)).members.map(
    ({ email, role }) => ({ email, role }),
  );

const bothStillIn = [
  { email: "avery@example.com", role: "owner" },
  { email: "blake@example.com", role: "partner" },
];

describe("an Administrator using Support Access can't", () => {
  it("leave the Household", async () => {
    const t = await testApp();
    const { avery, viewing: asBlake } = await viewing(t, "blake");

    await expectRefused(await t.request("POST", "/api/v1/household/leave", asBlake));
    expect(await householdPeople(t, avery.cookie)).toEqual(bothStillIn);
  });

  it("remove a Partner", async () => {
    const t = await testApp();
    const { avery, blake, viewing: asAvery } = await viewing(t);

    await expectRefused(await t.request("DELETE", `/api/v1/household/partners/${blake.id}`, asAvery));
    expect(await householdPeople(t, avery.cookie)).toEqual(bothStillIn);
  });

  it("hand over Ownership", async () => {
    const t = await testApp();
    const { avery, blake, viewing: asAvery } = await viewing(t);

    await expectRefused(await t.request("POST", `/api/v1/household/partners/${blake.id}/make-owner`, asAvery));
    expect(await householdPeople(t, avery.cookie)).toEqual(bothStillIn);
  });

  it("invite a Partner, or resend or cancel an invite", async () => {
    const t = await testApp();
    const { avery, viewing: asAvery } = await viewing(t);
    await t.request("POST", "/api/v1/household/invites", avery.cookie, { email: "cara@example.com" });
    const invites = async () =>
      (await t.get<{ invites: { id: string; email: string }[] }>("/api/v1/household", avery.cookie)).invites;
    const before = await invites();
    const sent = t.outbox.length;
    expect(before).toMatchObject([{ email: "cara@example.com" }]);
    const invite = `/api/v1/household/invites/${before[0]!.id}`;

    await expectRefused(await t.request("POST", "/api/v1/household/invites", asAvery, { email: "dana@example.com" }));
    await expectRefused(await t.request("POST", `${invite}/resend`, asAvery));
    await expectRefused(await t.request("DELETE", invite, asAvery));
    expect(await invites()).toEqual(before);
    expect(t.outbox).toHaveLength(sent);
  });

  it("join another Household, leaving this one", async () => {
    const t = await testApp();
    const avery = await t.signUp("Avery", "avery@example.com");
    const blake = await t.signUp("Blake", "blake@example.com");
    await t.request("POST", "/api/v1/household/invites", avery.cookie, { email: blake.email });
    const token = linkIn(t.outbox.at(-1)).split("/invite/")[1]!;
    await t.request("POST", "/api/v1/support-access", blake.cookie, {});
    const administrator = await signInAsAdministrator(t);
    const started = await t.request(
      "POST",
      `/api/v1/admin/users/${blake.id}/support-access-session`,
      administrator.cookie,
      {},
    );

    await expectRefused(
      await t.request("POST", "/api/v1/household/invites/accept", cookiesFrom(started), { token, confirmed: true }),
    );
    expect(await householdPeople(t, avery.cookie)).toEqual([{ email: "avery@example.com", role: "owner" }]);
  });

  it("change the password", async () => {
    const t = await testApp();
    const { viewing: asAvery } = await viewing(t);

    await expectRefused(
      await t.request("POST", "/api/auth/change-password", asAvery, {
        currentPassword: "correct horse battery",
        newPassword: "a brand new password",
      }),
    );
    // Server-side, past the sign-in rate limit the earlier sign-ins have reached.
    await expect(
      t.auth.api.signInEmail({ body: { email: "avery@example.com", password: "correct horse battery" } }),
    ).resolves.toBeDefined();
  });

  it("set a password by asking for a reset link", async () => {
    const t = await testApp();
    const { viewing: asAvery } = await viewing(t);
    const sent = t.outbox.length;

    await expectRefused(
      await t.request("POST", "/api/auth/request-password-reset", asAvery, { email: "avery@example.com" }),
    );
    expect(t.outbox).toHaveLength(sent);
  });

  it("change the email", async () => {
    const t = await testApp();
    const { avery, viewing: asAvery } = await viewing(t);

    await expectRefused(
      await t.request("POST", "/api/auth/change-email", asAvery, { newEmail: "someone@example.com" }),
    );
    expect(await t.get("/api/v1/me", avery.cookie)).toMatchObject({ email: "avery@example.com" });
  });

  it("connect or remove a Connected Account", async () => {
    const t = await testApp();
    const { viewing: asAvery } = await viewing(t);

    await expectRefused(
      await t.request("POST", "/api/auth/link-social", asAvery, { provider: "google", callbackURL: "/settings" }),
    );
    await expectRefused(await t.request("POST", "/api/auth/unlink-account", asAvery, { accountId: "any" }));
  });

  it("set up or change 2FA", async () => {
    const t = await testApp();
    const { viewing: asAvery } = await viewing(t);

    await expectRefused(
      await t.request("POST", "/api/auth/two-factor/enable", asAvery, { password: "correct horse battery" }),
    );
    await expectRefused(
      await t.request("POST", "/api/auth/two-factor/disable", asAvery, { password: "correct horse battery" }),
    );
  });

  it("switch the user's Support Access on again, or off", async () => {
    const t = await testApp();
    const { avery, viewing: asAvery } = await viewing(t);
    const before = await t.get("/api/v1/support-access", avery.cookie);

    await expectRefused(await t.request("POST", "/api/v1/support-access", asAvery, {}));
    await expectRefused(await t.request("DELETE", "/api/v1/support-access", asAvery));
    expect(await t.get("/api/v1/support-access", avery.cookie)).toEqual(before);
  });

  it("send Feedback as the user", async () => {
    const t = await testApp();
    const { viewing: asAvery } = await viewing(t);

    await expectRefused(
      await t.request("POST", "/api/v1/feedback", asAvery, { kind: "bug", message: "Not from Avery", page: "/" }),
    );
    expect(await t.db.select().from(schema.feedback)).toEqual([]);
  });

  it("use any Better Auth endpoint but reading the session, signing out and returning to the admin area", async () => {
    const t = await testApp();
    const { viewing: asAvery } = await viewing(t);
    const allowed = ["/get-session", "/sign-out", "/support-access/return"];
    const others = betterAuthEndpoints(t.auth).filter(({ path }) => !allowed.includes(path));

    const answered: string[] = [];
    for (const { method, path } of others) {
      const url = `/api/auth${path.replace(/:\w+/g, "any")}`;
      const res = await t.request(method, url, asAvery, method === "GET" ? undefined : {});
      if (res.status !== 403) answered.push(`${method} ${path}`);
      else await expectRefused(res);
    }

    expect(others.length).toBeGreaterThan(30);
    expect(answered).toEqual([]);
    const session = await t.request("GET", "/api/auth/get-session", asAvery);
    expect(await session.json()).toMatchObject({ user: { email: "avery@example.com" } });
  });

  it("dodge the refusal with a trailing slash or other case", async () => {
    const t = await testApp();
    const { viewing: asBlake } = await viewing(t, "blake");

    await expectRefused(await t.request("POST", "/api/v1/household/leave/", asBlake));
    await expectRefused(await t.request("POST", "/api/v1/Household/Leave", asBlake));
  });
});

describe("an Administrator using Support Access can otherwise do what the user can", () => {
  it("changes the user's name, and ends the session", async () => {
    const t = await testApp();
    const { viewing: asAvery } = await viewing(t);

    expect((await t.request("PATCH", "/api/v1/me", asAvery, { name: "Avery B" })).status).toBe(200);
    expect((await t.request("DELETE", "/api/v1/support-access-session", asAvery)).status).toBe(200);
  });

  it("leaves the user free to do all of it in their own session", async () => {
    const t = await testApp();
    const { avery, blake } = await viewing(t);

    expect((await t.request("POST", `/api/v1/household/partners/${blake.id}/make-owner`, avery.cookie)).status).toBe(
      204,
    );
    expect(
      (
        await t.request("POST", "/api/auth/change-password", avery.cookie, {
          currentPassword: "correct horse battery",
          newPassword: "a brand new password",
        })
      ).status,
    ).toBe(200);
  });
});

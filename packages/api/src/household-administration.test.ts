import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoggedAction } from "./action-log";
import type { ManagedHousehold } from "./household-administration";
import { signInAsAdministrator } from "./administrator-test-helpers";
import { householdOf } from "./households";
import { testApp } from "./test-helpers";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

/** Past Better Auth's limit of three sign-ins in ten seconds. */
const later = () => vi.setSystemTime(Date.now() + 10_000);

/** Avery, the Owner, with Blake and Carol as her Partners, and Ada, an Administrator, signed in. */
async function household() {
  const t = await testApp();
  const signUp = async (name: string, email: string) => {
    later();
    return t.signUp(name, email);
  };
  const avery = await signUp("Avery", "avery@example.com");
  const blake = await signUp("Blake", "blake@example.com");
  const carol = await signUp("Carol", "carol@example.com");
  await t.joinHousehold(avery, blake);
  await t.joinHousehold(avery, carol);
  later();
  const ada = await signInAsAdministrator(t);
  const { id: householdId } = (await householdOf(t.db, avery.id))!;

  const makeOwner = (userId: string, email: string, cookie = ada.cookie) =>
    t.request("POST", `/api/v1/admin/households/${householdId}/make-owner`, cookie, { userId, email });

  const rolesOf = async () => {
    const res = await t.request("GET", `/api/v1/admin/households/${householdId}`, ada.cookie);
    const { household } = (await res.json()) as { household: ManagedHousehold };
    return Object.fromEntries(household.people.map(({ email, role }) => [email, role]));
  };

  return { ...t, avery, blake, carol, ada, householdId, makeOwner, rolesOf };
}

describe("the admin Household page", () => {
  it("lists the Household's people and their roles, Owner first", async () => {
    const { request, ada, avery, blake, carol, householdId } = await household();

    const res = await request("GET", `/api/v1/admin/households/${householdId}`, ada.cookie);

    expect(res.status).toBe(200);
    const { household: found } = (await res.json()) as { household: ManagedHousehold };
    expect(found).toMatchObject({ id: householdId, ownerName: "Avery" });
    expect(found.people).toEqual([
      expect.objectContaining({ id: avery.id, name: "Avery", email: avery.email, role: "owner" }),
      expect.objectContaining({ id: blake.id, name: "Blake", email: blake.email, role: "partner" }),
      expect.objectContaining({ id: carol.id, name: "Carol", email: carol.email, role: "partner" }),
    ]);
  });

  it("is a 404 for a Household that doesn't exist", async () => {
    const { request, ada } = await household();

    expect((await request("GET", "/api/v1/admin/households/00000000-0000-4000-8000-000000000000", ada.cookie)).status).toBe(404);
    expect((await request("GET", "/api/v1/admin/households/nothing", ada.cookie)).status).toBe(404);
  });

  it("is for Administrators only", async () => {
    const { request, avery, householdId } = await household();

    expect((await request("GET", `/api/v1/admin/households/${householdId}`, avery.cookie)).status).toBe(403);
  });
});

describe("Make Owner", () => {
  it("makes the Partner the Owner and the previous Owner a Partner", async () => {
    const { makeOwner, rolesOf, blake } = await household();

    const res = await makeOwner(blake.id, blake.email);

    expect(res.status).toBe(204);
    expect(await rolesOf()).toEqual({
      "avery@example.com": "partner",
      "blake@example.com": "owner",
      "carol@example.com": "partner",
    });
  });

  it("goes ahead only once the Partner's email is typed exactly", async () => {
    const { makeOwner, rolesOf, blake, carol } = await household();
    const before = await rolesOf();

    for (const typed of ["", "blake@example", carol.email, "Blake@Example.com"]) {
      const res = await makeOwner(blake.id, typed);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: "email_mismatch" });
    }

    expect(await rolesOf()).toEqual(before);
  });

  it("is a 404 for anyone not a Partner of the Household", async () => {
    const { auth, request, ada, makeOwner, rolesOf, avery } = await household();
    const { user: erin } = await auth.api.signUpEmail({ body: { name: "Erin", email: "erin@example.com", password: "correct horse battery" } });
    const before = await rolesOf();

    expect((await makeOwner(avery.id, avery.email)).status).toBe(404);
    expect((await makeOwner(erin.id, erin.email)).status).toBe(404);
    expect((await makeOwner("nobody", "nobody@example.com")).status).toBe(404);
    const elsewhere = { userId: erin.id, email: erin.email };
    expect((await request("POST", "/api/v1/admin/households/nothing/make-owner", ada.cookie, elsewhere)).status).toBe(404);

    expect(await rolesOf()).toEqual(before);
  });

  it("is for Administrators only", async () => {
    const { makeOwner, rolesOf, avery, blake } = await household();
    const before = await rolesOf();

    expect((await makeOwner(blake.id, blake.email, avery.cookie)).status).toBe(403);

    expect(await rolesOf()).toEqual(before);
  });

  it("emails the new Owner and the previous Owner", async () => {
    const { outbox, makeOwner, avery, blake, carol } = await household();
    const sent = outbox.length;

    expect((await makeOwner(blake.id, blake.email)).status).toBe(204);

    const emails = outbox.slice(sent);
    expect(emails.map((email) => email.to).sort()).toEqual([avery.email, blake.email]);
    expect(emails.find((email) => email.to === blake.email)!.text).toMatch(/Administrator made you the Owner/);
    expect(emails.find((email) => email.to === avery.email)!.text).toMatch(/Administrator made Blake the Owner/);
    expect(emails.some((email) => email.to === carol.email)).toBe(false);
  });

  it("is made even when its emails can't be sent", async () => {
    const { mail, makeOwner, rolesOf, blake } = await household();
    mail.failing = true;

    expect((await makeOwner(blake.id, blake.email)).status).toBe(204);

    expect(await rolesOf()).toMatchObject({ "blake@example.com": "owner" });
  });

  it("is recorded in the Action log, and a refused one isn't", async () => {
    const { request, ada, makeOwner, blake, carol } = await household();

    await makeOwner(carol.id, "wrong@example.com");
    await makeOwner(blake.id, blake.email);

    const res = await request("GET", "/api/v1/admin/actions", ada.cookie);
    const { actions } = (await res.json()) as { actions: LoggedAction[] };
    expect(actions).toEqual([expect.objectContaining({ administratorEmail: ada.email, action: "made_owner", subject: blake.email })]);
  });

  it("leaves pending invites valid", async () => {
    const { request, makeOwner, avery, blake } = await household();
    expect((await request("POST", "/api/v1/household/invites", avery.cookie, { email: "dana@example.com" })).status).toBe(201);

    expect((await makeOwner(blake.id, blake.email)).status).toBe(204);

    const res = await request("GET", "/api/v1/household", blake.cookie);
    const { invites } = (await res.json()) as { invites: { email: string }[] };
    expect(invites.map((invite) => invite.email)).toEqual(["dana@example.com"]);
  });

  it("leaves exactly one Owner when two are made at once", async () => {
    const { makeOwner, rolesOf, blake, carol } = await household();

    await Promise.all([makeOwner(blake.id, blake.email), makeOwner(carol.id, carol.email)]);

    // One after the other, whichever goes second making its Partner the Owner over the first's.
    const roles = await rolesOf();
    expect(Object.values(roles).filter((role) => role === "owner")).toHaveLength(1);
    expect(roles["avery@example.com"]).toBe("partner");
  });

  it("leaves exactly one Owner when the Owner hands over at the same time", async () => {
    const { request, makeOwner, rolesOf, avery, blake, carol } = await household();

    await Promise.all([makeOwner(blake.id, blake.email), request("POST", `/api/v1/household/partners/${carol.id}/make-owner`, avery.cookie)]);

    const roles = Object.values(await rolesOf());
    expect(roles.filter((role) => role === "owner")).toHaveLength(1);
  });
});

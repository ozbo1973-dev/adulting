import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handOver } from "./household-handover";
import { cancelInvite, inviteToHousehold, resendInvite } from "./household-invites";
import { householdOf, type Caller } from "./households";
import { linkIn, testApp } from "./test-helpers";

function at(instant: string) {
  vi.setSystemTime(new Date(instant));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2026-10-20T12:00:00Z");
});

afterEach(() => {
  vi.useRealTimers();
});

type Person = { id: string; email: string; cookie: string };
type Details = { role: string; members: { email: string; role: string }[]; invites: { email: string }[] };

async function setup() {
  const base = await testApp();
  const { db, outbox, request, get } = base;

  async function signUp(name: string, email: string): Promise<Person> {
    // Past Better Auth's limit of three sign-ins in ten seconds.
    vi.setSystemTime(Date.now() + 10_000);
    return base.signUp(name, email);
  }

  /** Invites `email`, answering the invite link's token. */
  async function invite(owner: Person, email: string) {
    expect((await request("POST", "/api/v1/household/invites", owner.cookie, { email })).status).toBe(201);
    return linkIn(outbox.at(-1)).split("/invite/")[1]!;
  }

  const join = base.joinHousehold;

  const makeOwner = (by: Person, to: string) => request("POST", `/api/v1/household/partners/${to}/make-owner`, by.cookie);

  return { db, signUp, request, get, invite, join, makeOwner };
}

/** Avery, the Owner, with Blake and Carol as her Partners. */
async function household() {
  const context = await setup();
  const avery = await context.signUp("Avery", "avery@example.com");
  const blake = await context.signUp("Blake", "blake@example.com");
  const carol = await context.signUp("Carol", "carol@example.com");
  await context.join(avery, blake);
  await context.join(avery, carol);
  const { id: householdId } = (await householdOf(context.db, avery.id))!;
  return { ...context, avery, blake, carol, householdId };
}

/** Avery as the request found her: her Household's Owner. */
const averyAsOwner = (avery: Person, householdId: string): Caller => ({ userId: avery.id, householdId, role: "owner", name: "Avery" });

/** Emailing that goes nowhere, for what's called directly. */
const mail = { sendEmail: async () => {}, appUrl: "http://localhost:3000" };

type Invites = { invites: { id: string; email: string; expiresAt: string }[] };

const rolesOf = (details: Details) => Object.fromEntries(details.members.map(({ email, role }) => [email, role]));

describe("making a Partner the Owner", () => {
  it("makes them the Owner and the old Owner a Partner, in the same Household", async () => {
    const { db, get, makeOwner, avery, blake, carol, householdId } = await household();

    const res = await makeOwner(avery, blake.id);

    expect(res.status).toBe(204);
    expect(rolesOf(await get<Details>("/api/v1/household", carol.cookie))).toEqual({
      "avery@example.com": "partner",
      "blake@example.com": "owner",
      "carol@example.com": "partner",
    });
    expect(await householdOf(db, avery.id)).toEqual({ id: householdId, role: "partner" });
    expect((await get<Details>("/api/v1/household", blake.cookie)).role).toBe("owner");
  });

  it("gives the new Owner the Owner's controls, and takes them from the old one", async () => {
    const { request, get, invite, makeOwner, avery, blake, carol } = await household();
    expect((await makeOwner(avery, blake.id)).status).toBe(204);

    const dueSoon = { dueSoonDays: 10 };
    expect((await request("POST", "/api/v1/household/invites", avery.cookie, { email: "dana@example.com" })).status).toBe(403);
    expect((await request("PATCH", "/api/v1/preferences", avery.cookie, dueSoon)).status).toBe(403);
    expect((await request("DELETE", `/api/v1/household/partners/${carol.id}`, avery.cookie)).status).toBe(403);
    expect((await makeOwner(avery, carol.id)).status).toBe(403);

    await invite(blake, "dana@example.com");
    const [pending] = (await get<{ invites: { id: string }[] }>("/api/v1/household", blake.cookie)).invites;
    expect((await request("POST", `/api/v1/household/invites/${pending!.id}/resend`, avery.cookie)).status).toBe(403);
    expect((await request("DELETE", `/api/v1/household/invites/${pending!.id}`, avery.cookie)).status).toBe(403);
    expect((await request("POST", `/api/v1/household/invites/${pending!.id}/resend`, blake.cookie)).status).toBe(200);
    expect((await request("PATCH", "/api/v1/preferences", blake.cookie, dueSoon)).status).toBe(200);
    expect((await request("DELETE", `/api/v1/household/partners/${carol.id}`, blake.cookie)).status).toBe(204);
    expect((await makeOwner(blake, avery.id)).status).toBe(204);
    expect(rolesOf(await get<Details>("/api/v1/household", avery.cookie))).toEqual({
      "avery@example.com": "owner",
      "blake@example.com": "partner",
    });
  });

  it("is refused to a Partner, and for anyone not a Partner of the Household", async () => {
    const { db, signUp, makeOwner, avery, blake, carol, householdId } = await household();
    const stranger = await signUp("Erin", "erin@example.com");

    expect((await makeOwner(blake, blake.id)).status).toBe(403);
    expect((await makeOwner(blake, carol.id)).status).toBe(403);
    expect((await makeOwner(avery, avery.id)).status).toBe(404);
    expect((await makeOwner(avery, stranger.id)).status).toBe(404);
    expect((await makeOwner(avery, "nobody")).status).toBe(404);

    expect(await householdOf(db, avery.id)).toEqual({ id: householdId, role: "owner" });
    expect(await householdOf(db, blake.id)).toEqual({ id: householdId, role: "partner" });
    expect(await householdOf(db, stranger.id)).toMatchObject({ role: "owner" });
  });

  it("leaves exactly one Owner when two handovers are made at once", async () => {
    const { get, makeOwner, avery, blake, carol } = await household();

    const statuses = (await Promise.all([makeOwner(avery, blake.id), makeOwner(avery, carol.id)])).map((res) => res.status);

    expect(statuses.filter((status) => status === 204)).toHaveLength(1);
    const roles = rolesOf(await get<Details>("/api/v1/household", avery.cookie));
    expect(Object.values(roles).filter((role) => role === "owner")).toHaveLength(1);
    expect(roles["avery@example.com"]).toBe("partner");
  });

  it("makes only the first of two handovers made at once by an Owner both found as the Owner", async () => {
    const { db, get, avery, blake, carol, householdId } = await household();
    const caller = averyAsOwner(avery, householdId);

    const results = await Promise.all([handOver(db, caller, blake.id), handOver(db, caller, carol.id)]);

    expect(results).toEqual([{ handedOver: true }, { error: "owner_only" }]);
    expect(rolesOf(await get<Details>("/api/v1/household", avery.cookie))).toEqual({
      "avery@example.com": "partner",
      "blake@example.com": "owner",
      "carol@example.com": "partner",
    });
  });

  it("lets the old Owner leave", async () => {
    const { get, request, makeOwner, avery, blake } = await household();
    expect((await makeOwner(avery, blake.id)).status).toBe(204);

    expect((await request("POST", "/api/v1/household/leave", avery.cookie)).status).toBe(200);

    expect(await get<Details>("/api/v1/household", avery.cookie)).toMatchObject({ role: "owner", members: [{ email: avery.email }] });
    expect(rolesOf(await get<Details>("/api/v1/household", blake.cookie))).toEqual({
      "blake@example.com": "owner",
      "carol@example.com": "partner",
    });
  });

  it("keeps pending invites valid", async () => {
    const { db, signUp, request, invite, makeOwner, avery, blake, householdId } = await household();
    const dana = await signUp("Dana", "dana@example.com");
    const token = await invite(avery, dana.email);

    expect((await makeOwner(avery, blake.id)).status).toBe(204);

    expect((await request("POST", "/api/v1/household/invites/accept", dana.cookie, { token, confirmed: true })).status).toBe(200);
    expect(await householdOf(db, dana.id)).toEqual({ id: householdId, role: "partner" });
  });
});

describe("an Owner who hands over while an invite act is still running", () => {
  it("has their invite refused", async () => {
    const { db, get, makeOwner, avery, blake, householdId } = await household();
    const stale = averyAsOwner(avery, householdId);
    expect((await makeOwner(avery, blake.id)).status).toBe(204);

    expect(await inviteToHousehold(db, stale, { email: "dana@example.com" }, mail)).toEqual({ error: "owner_only" });
    expect((await get<Invites>("/api/v1/household", blake.cookie)).invites).toEqual([]);
  });

  it("has their resend refused, the invite's link and expiry left as they were", async () => {
    const { db, get, invite, makeOwner, avery, blake, householdId } = await household();
    await invite(avery, "dana@example.com");
    const before = (await get<Invites>("/api/v1/household", avery.cookie)).invites;
    const stale = averyAsOwner(avery, householdId);
    expect((await makeOwner(avery, blake.id)).status).toBe(204);
    at("2026-10-21T12:00:00Z");

    expect(await resendInvite(db, stale, before[0]!.id, mail)).toEqual({ error: "owner_only" });
    expect((await get<Invites>("/api/v1/household", blake.cookie)).invites).toEqual(before);
  });

  it("has their cancel refused, the invite left pending", async () => {
    const { db, get, invite, makeOwner, avery, blake, householdId } = await household();
    await invite(avery, "dana@example.com");
    const before = (await get<Invites>("/api/v1/household", avery.cookie)).invites;
    const stale = averyAsOwner(avery, householdId);
    expect((await makeOwner(avery, blake.id)).status).toBe(204);

    expect(await cancelInvite(db, stale, before[0]!.id)).toEqual({ error: "owner_only" });
    expect((await get<Invites>("/api/v1/household", blake.cookie)).invites).toEqual(before);
  });
});

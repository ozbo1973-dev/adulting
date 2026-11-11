import { createTestDb } from "@adulting/database/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Email } from "./email";
import { handOver } from "./household-handover";
import { householdOf } from "./households";
import { cookiesFrom, linkIn, origin, post, testSecret } from "./test-helpers";

const password = "correct horse battery";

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
  const db = await createTestDb();
  const outbox: Email[] = [];
  const sendEmail = async (email: Email) => {
    outbox.push(email);
  };
  const auth = createAuth({ db, baseURL: origin, secret: testSecret, sendEmail });
  const app = createApp({ getDb: () => db, getAuth: () => auth, getInviteMail: () => ({ sendEmail, appUrl: origin }) });

  async function signUp(name: string, email: string): Promise<Person> {
    // Past Better Auth's limit of three sign-ins in ten seconds.
    vi.setSystemTime(Date.now() + 10_000);
    await post(app, "/api/auth/sign-up/email", { name, email, password });
    await app.request(linkIn(outbox.at(-1)));
    const res = await post(app, "/api/auth/sign-in/email", { email, password });
    const { user } = (await res.json()) as { user: { id: string } };
    return { id: user.id, email, cookie: cookiesFrom(res) };
  }

  const request = (method: string, path: string, cookie: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json", origin, cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const get = async <T>(path: string, cookie: string) => (await (await request("GET", path, cookie)).json()) as T;

  /** Invites `email`, answering the invite link's token. */
  async function invite(owner: Person, email: string) {
    expect((await request("POST", "/api/v1/household/invites", owner.cookie, { email })).status).toBe(201);
    return linkIn(outbox.at(-1)).split("/invite/")[1]!;
  }

  async function join(owner: Person, person: Person) {
    const token = await invite(owner, person.email);
    expect((await request("POST", "/api/v1/household/invites/accept", person.cookie, { token, confirmed: true })).status).toBe(200);
  }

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
    const caller = { userId: avery.id, householdId };

    const results = await Promise.all([handOver(db, caller, blake.id), handOver(db, caller, carol.id)]);

    expect(results).toEqual([{ handedOver: true }, { error: "not_found" }]);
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

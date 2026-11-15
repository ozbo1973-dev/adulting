import { count } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoggedAction } from "./action-log";
import type { AdminHousehold } from "./admin-households";
import { signInAsAdministrator } from "./administrator-test-helpers";
import { copiedTables, householdRowsOf, NOT_RECORDS } from "./household-tables";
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

/** Avery, the Owner, with Blake as her Partner, Erin alone in her own Household, and Ada, an Administrator, signed in. */
async function people() {
  const t = await testApp();
  const signUp = async (name: string, email: string) => {
    later();
    return t.signUp(name, email);
  };
  const avery = await signUp("Avery", "avery@example.com");
  const blake = await signUp("Blake", "blake@example.com");
  const erin = await signUp("Erin", "erin@example.com");
  await t.joinHousehold(avery, blake);
  later();
  const ada = await signInAsAdministrator(t);
  const averysHousehold = (await householdOf(t.db, avery.id))!.id;
  const erinsHousehold = (await householdOf(t.db, erin.id))!.id;

  const deleteUser = (householdId: string, userId: string, email: string, cookie = ada.cookie) =>
    t.request("POST", `/api/v1/admin/households/${householdId}/delete-user`, cookie, { userId, email });

  /** The Household's people by email, or undefined once it's gone. */
  const peopleOf = async (householdId: string) => {
    const res = await t.request("GET", `/api/v1/admin/households/${householdId}`, ada.cookie);
    if (res.status === 404) return undefined;
    const { household } = (await res.json()) as { household: AdminHousehold };
    return household.people.map(({ email }) => email);
  };

  return { ...t, avery, blake, erin, ada, averysHousehold, erinsHousehold, deleteUser, peopleOf };
}

describe("Delete user", () => {
  it("removes a Partner and signs them out, and the Household and its records carry on", async () => {
    const { request, get, deleteUser, peopleOf, avery, blake, averysHousehold } = await people();
    expect((await request("POST", "/api/v1/vehicles", avery.cookie, { name: "Civic" })).status).toBe(201);

    const res = await deleteUser(averysHousehold, blake.id, blake.email);

    expect(res.status).toBe(204);
    expect(await peopleOf(averysHousehold)).toEqual([avery.email]);
    expect((await request("GET", "/api/v1/me", blake.cookie)).status).toBe(401);
    const vehicles = await get<{ name: string }[]>("/api/v1/vehicles", avery.cookie);
    expect(vehicles.map((vehicle) => vehicle.name)).toEqual(["Civic"]);
  });

  it("removes an Owner with no Partners along with their Household and every record in it", async () => {
    const { db, request, deleteUser, peopleOf, erin, erinsHousehold, averysHousehold, avery } = await people();
    const civic = { name: "Civic", maintenanceItems: [{ name: "Oil change", intervalMonths: 6 }] };
    expect((await request("POST", "/api/v1/vehicles", erin.cookie, civic)).status).toBe(201);
    expect((await request("POST", "/api/v1/household/invites", erin.cookie, { email: "dana@example.com" })).status).toBe(201);
    expect((await request("POST", "/api/v1/vehicles", avery.cookie, { name: "Golf" })).status).toBe(201);
    const rowsOf = async (householdId: string) => {
      let rows = 0;
      for (const table of [...copiedTables, ...NOT_RECORDS]) {
        const [row] = await db.select({ rows: count() }).from(table).where(householdRowsOf(table, householdId));
        rows += row!.rows;
      }
      return rows;
    };
    const averysRows = await rowsOf(averysHousehold);
    expect(await rowsOf(erinsHousehold)).toBeGreaterThan(3);

    const res = await deleteUser(erinsHousehold, erin.id, erin.email);

    expect(res.status).toBe(204);
    expect(await peopleOf(erinsHousehold)).toBeUndefined();
    expect(await rowsOf(erinsHousehold)).toBe(0);
    expect((await request("GET", "/api/v1/me", erin.cookie)).status).toBe(401);
    expect(await rowsOf(averysHousehold)).toBe(averysRows);
  });

  it("refuses an Owner with Partners, saying why", async () => {
    const { deleteUser, peopleOf, avery, blake, averysHousehold } = await people();

    const res = await deleteUser(averysHousehold, avery.id, avery.email);

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "has_partners", message: expect.stringMatching(/Partners/) });
    expect(await peopleOf(averysHousehold)).toEqual([avery.email, blake.email]);
  });

  it("goes ahead only once the user's email is typed exactly", async () => {
    const { deleteUser, peopleOf, avery, blake, averysHousehold } = await people();

    for (const typed of ["", "blake@example", avery.email, "Blake@Example.com"]) {
      const res = await deleteUser(averysHousehold, blake.id, typed);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: "email_mismatch" });
    }

    expect(await peopleOf(averysHousehold)).toEqual([avery.email, blake.email]);
  });

  it("is a 404 for anyone not in the Household", async () => {
    const { deleteUser, peopleOf, avery, blake, erin, averysHousehold, erinsHousehold, ada } = await people();

    expect((await deleteUser(averysHousehold, erin.id, erin.email)).status).toBe(404);
    expect((await deleteUser(erinsHousehold, blake.id, blake.email)).status).toBe(404);
    expect((await deleteUser(averysHousehold, ada.id, ada.email)).status).toBe(404);
    expect((await deleteUser(averysHousehold, "nobody", "nobody@example.com")).status).toBe(404);
    expect((await deleteUser("nothing", blake.id, blake.email)).status).toBe(404);

    expect(await peopleOf(averysHousehold)).toEqual([avery.email, blake.email]);
    expect(await peopleOf(erinsHousehold)).toEqual([erin.email]);
  });

  it("is for Administrators only", async () => {
    const { deleteUser, peopleOf, avery, blake, averysHousehold } = await people();

    expect((await deleteUser(averysHousehold, blake.id, blake.email, avery.cookie)).status).toBe(403);

    expect(await peopleOf(averysHousehold)).toEqual([avery.email, blake.email]);
  });

  it("emails the deleted user that an Administrator deleted their account", async () => {
    const { outbox, deleteUser, blake, erin, averysHousehold, erinsHousehold } = await people();
    const sent = outbox.length;

    await deleteUser(averysHousehold, blake.id, blake.email);
    await deleteUser(erinsHousehold, erin.id, erin.email);

    const emails = outbox.slice(sent);
    expect(emails.map((email) => email.to)).toEqual([blake.email, erin.email]);
    for (const email of emails) expect(email.text).toMatch(/An Administrator deleted your Adulting account/);
    expect(emails[1]!.text).toMatch(/Household/);
  });

  it("is made even when its email can't be sent", async () => {
    const { mail, deleteUser, peopleOf, avery, blake, averysHousehold } = await people();
    mail.failing = true;

    expect((await deleteUser(averysHousehold, blake.id, blake.email)).status).toBe(204);

    expect(await peopleOf(averysHousehold)).toEqual([avery.email]);
  });

  it("is recorded in the Action log, and a refused one isn't", async () => {
    const { request, ada, deleteUser, avery, blake, averysHousehold } = await people();

    await deleteUser(averysHousehold, avery.id, avery.email);
    await deleteUser(averysHousehold, blake.id, "wrong@example.com");
    await deleteUser(averysHousehold, blake.id, blake.email);

    const res = await request("GET", "/api/v1/admin/actions", ada.cookie);
    const { actions } = (await res.json()) as { actions: LoggedAction[] };
    expect(actions).toEqual([expect.objectContaining({ administratorEmail: ada.email, action: "deleted_user", subject: blake.email })]);
  });
});

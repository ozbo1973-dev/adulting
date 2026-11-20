import { count } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LoggedAction } from "./action-log";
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

  const deleteHousehold = (householdId: string, name: string, cookie = ada.cookie) =>
    t.request("POST", `/api/v1/admin/households/${householdId}/delete`, cookie, { name });

  /** How many rows of records, and everything else that's the Household's, it has. */
  const rowsOf = async (householdId: string) => {
    let rows = 0;
    for (const table of [...copiedTables, ...NOT_RECORDS]) {
      const [row] = await t.db.select({ rows: count() }).from(table).where(householdRowsOf(table, householdId));
      rows += row!.rows;
    }
    return rows;
  };

  const exists = async (householdId: string) =>
    (await t.request("GET", `/api/v1/admin/households/${householdId}`, ada.cookie)).status === 200;

  return { ...t, avery, blake, erin, ada, averysHousehold, erinsHousehold, deleteHousehold, rowsOf, exists };
}

describe("Delete Household", () => {
  it("removes the Household, every record in it, and every user in it", async () => {
    const { request, deleteHousehold, rowsOf, exists, avery, blake, erin, averysHousehold, erinsHousehold } = await people();
    const civic = { name: "Civic", maintenanceItems: [{ name: "Oil change", intervalMonths: 6 }] };
    expect((await request("POST", "/api/v1/vehicles", avery.cookie, civic)).status).toBe(201);
    expect((await request("POST", "/api/v1/household/invites", avery.cookie, { email: "dana@example.com" })).status).toBe(201);
    expect((await request("POST", "/api/v1/vehicles", erin.cookie, { name: "Golf" })).status).toBe(201);
    expect(await rowsOf(averysHousehold)).toBeGreaterThan(3);
    const erinsRows = await rowsOf(erinsHousehold);

    const res = await deleteHousehold(averysHousehold, "Avery's Household");

    expect(res.status).toBe(204);
    expect(await exists(averysHousehold)).toBe(false);
    expect(await rowsOf(averysHousehold)).toBe(0);
    for (const person of [avery, blake]) expect((await request("GET", "/api/v1/me", person.cookie)).status).toBe(401);
    expect((await request("GET", "/api/v1/me", erin.cookie)).status).toBe(200);
    expect(await rowsOf(erinsHousehold)).toBe(erinsRows);
  });

  it("goes ahead only once the Household's name is typed exactly", async () => {
    const { deleteHousehold, exists, averysHousehold } = await people();

    for (const typed of ["", "Avery", "avery's household", "Erin's Household", "Avery's Household!"]) {
      const res = await deleteHousehold(averysHousehold, typed);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: "name_mismatch", message: expect.stringMatching(/name/) });
    }

    expect(await exists(averysHousehold)).toBe(true);
  });

  it("is a 404 for a Household that isn't there", async () => {
    const { deleteHousehold, averysHousehold } = await people();

    expect((await deleteHousehold("nothing", "Avery's Household")).status).toBe(404);
    expect((await deleteHousehold("00000000-0000-4000-8000-000000000000", "Avery's Household")).status).toBe(404);
    expect((await deleteHousehold(averysHousehold, "Avery's Household")).status).toBe(204);
    expect((await deleteHousehold(averysHousehold, "Avery's Household")).status).toBe(404);
  });

  it("is for Administrators only", async () => {
    const { deleteHousehold, exists, avery, averysHousehold } = await people();

    expect((await deleteHousehold(averysHousehold, "Avery's Household", avery.cookie)).status).toBe(403);

    expect(await exists(averysHousehold)).toBe(true);
  });

  it("emails everyone whose account was deleted that an Administrator deleted it", async () => {
    const { outbox, deleteHousehold, avery, blake, averysHousehold } = await people();
    const sent = outbox.length;

    await deleteHousehold(averysHousehold, "Avery's Household");

    const emails = outbox.slice(sent);
    expect(emails.map((email) => email.to).sort()).toEqual([avery.email, blake.email]);
    for (const email of emails) {
      expect(email.text).toMatch(/An Administrator deleted your Adulting account/);
      expect(email.text).toMatch(/Household and all its records were deleted/);
    }
  });

  it("is made even when its emails can't be sent", async () => {
    const { mail, deleteHousehold, exists, averysHousehold } = await people();
    mail.failing = true;

    expect((await deleteHousehold(averysHousehold, "Avery's Household")).status).toBe(204);

    expect(await exists(averysHousehold)).toBe(false);
  });

  it("is recorded in the Action log with its people, and a refused one isn't", async () => {
    const { request, ada, deleteHousehold, averysHousehold } = await people();

    await deleteHousehold(averysHousehold, "Erin's Household");
    await deleteHousehold(averysHousehold, "Avery's Household");

    const res = await request("GET", "/api/v1/admin/actions", ada.cookie);
    const { actions } = (await res.json()) as { actions: LoggedAction[] };
    expect(actions).toEqual([
      expect.objectContaining({
        administratorEmail: ada.email,
        action: "deleted_household",
        subject: "Avery's Household (avery@example.com, blake@example.com)",
      }),
    ]);
  });
});

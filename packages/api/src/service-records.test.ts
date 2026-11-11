import { createTestDb } from "@adulting/database/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Email } from "./email";
import { cookiesFrom, linkIn, origin, post, testSecret, unsentInviteMail } from "./test-helpers";

async function setup() {
  const db = await createTestDb();
  const outbox: Email[] = [];
  const auth = createAuth({
    db,
    baseURL: origin,
    secret: testSecret,
    sendEmail: async (email) => {
      outbox.push(email);
    },
  });
  const app = createApp({ getDb: () => db, getAuth: () => auth, getInviteMail: unsentInviteMail });

  /** Signs up and verifies a user, returning their session cookie. */
  async function signUp(name: string, email: string) {
    const password = "correct horse battery";
    await post(app, "/api/auth/sign-up/email", { name, email, password });
    await app.request(linkIn(outbox.at(-1)));
    return cookiesFrom(await post(app, "/api/auth/sign-in/email", { email, password }));
  }

  return { app, signUp };
}

type App = Awaited<ReturnType<typeof setup>>["app"];

function send(app: App, method: string, path: string, cookie: string, body?: unknown) {
  return app.request(path, {
    method,
    headers: { "content-type": "application/json", origin, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

type Created = { id: string };

async function create(app: App, cookie: string, path: string, body: Record<string, unknown>) {
  return (await (await send(app, "POST", path, cookie, body)).json()) as Created;
}

async function get(app: App, cookie: string, path: string) {
  return (await send(app, "GET", path, cookie)).json();
}

/** A user with one Vehicle, last read at 43,000 miles. */
async function withVehicle() {
  const { app, signUp } = await setup();
  const cookie = await signUp("Avery", "avery@example.com");
  const civic = await create(app, cookie, "/api/v1/vehicles", { name: "Civic" });
  await send(app, "POST", "/api/v1/mileage-readings", cookie, { vehicleId: civic.id, date: "2026-10-01", mileage: 43_000 });
  return { app, signUp, cookie, vehicleId: civic.id };
}

type Item = { id: string; lastDoneDate: string | null; nextDue: { date: string | null; mileage: number | null } | null };

/** The user's item `id` as listed. */
async function item(app: App, cookie: string, id: string) {
  const items = (await get(app, cookie, "/api/v1/maintenance-items")) as Item[];
  return items.find((each) => each.id === id);
}

// Today is 2026-10-20, in UTC until the user saves a time zone.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("/api/v1/service-records", () => {
  it("logs a record that completes several items, each per its repeat mode", async () => {
    const { app, cookie, vehicleId } = await withVehicle();
    const oilChange = await create(app, cookie, "/api/v1/maintenance-items", {
      vehicleId,
      name: "Oil change",
      intervalMonths: 6,
      intervalMiles: 5_000,
      lastDoneDate: "2026-04-01",
      lastDoneMileage: 38_000,
      // Set directly, so completing it clears this.
      dueMileage: 42_000,
    });
    const registration = await create(app, cookie, "/api/v1/maintenance-items", {
      vehicleId,
      name: "Registration renewal",
      repeat: "fixed_date",
      intervalMonths: 12,
      dueDate: "2026-09-30",
    });
    const recall = await create(app, cookie, "/api/v1/maintenance-items", {
      vehicleId,
      name: "Recall fix",
      repeat: "one_time",
      dueDate: "2026-12-01",
    });

    const res = await send(app, "POST", "/api/v1/service-records", cookie, {
      vehicleId,
      date: "2026-10-12",
      mileage: 43_500,
      costCents: 18_950,
      shop: " Main St Auto ",
      notes: "Synthetic oil",
      maintenanceItemIds: [oilChange.id, registration.id, recall.id],
    });

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      id: expect.any(String),
      vehicleId,
      date: "2026-10-12",
      mileage: 43_500,
      costCents: 18_950,
      shop: "Main St Auto",
      notes: "Synthetic oil",
      maintenanceItems: [
        { id: oilChange.id, name: "Oil change" },
        { id: registration.id, name: "Registration renewal" },
        { id: recall.id, name: "Recall fix" },
      ],
    });
    expect(await item(app, cookie, oilChange.id)).toMatchObject({
      lastDoneDate: "2026-10-12",
      lastDoneMileage: 43_500,
      dueMileage: null,
      nextDue: { date: "2027-04-12", mileage: 48_500, overridden: false },
    });
    // A year on from when it fell due, though renewed late.
    expect(await item(app, cookie, registration.id)).toMatchObject({ nextDue: { date: "2027-09-30" }, status: "not_due" });
    expect(await item(app, cookie, recall.id)).toMatchObject({ nextDue: null, status: "done" });
  });

  it("logs a one-off repair that completes nothing, and lists a Vehicle's records newest first", async () => {
    const { app, cookie, vehicleId } = await withVehicle();
    const truck = await create(app, cookie, "/api/v1/vehicles", { name: "Truck" });
    await create(app, cookie, "/api/v1/service-records", { vehicleId, date: "2026-03-02", mileage: 39_000 });
    const repair = await send(app, "POST", "/api/v1/service-records", cookie, {
      vehicleId,
      date: "2026-09-14",
      mileage: 42_700,
      costCents: 41_000,
      notes: "Replaced alternator",
    });
    await create(app, cookie, "/api/v1/service-records", { vehicleId: truck.id, date: "2026-10-01", mileage: 120_000 });

    expect(repair.status).toBe(201);
    expect(await repair.json()).toMatchObject({ shop: null, notes: "Replaced alternator", maintenanceItems: [] });
    const records = (await get(app, cookie, `/api/v1/service-records?vehicleId=${vehicleId}`)) as { date: string }[];
    expect(records.map((record) => record.date)).toEqual(["2026-09-14", "2026-03-02"]);
    expect(await get(app, cookie, "/api/v1/service-records")).toHaveLength(3);
  });

  it("counts a record's mileage as the Vehicle's latest when it's the latest reading", async () => {
    const { app, cookie, vehicleId } = await withVehicle();
    const tires = await create(app, cookie, "/api/v1/maintenance-items", {
      vehicleId,
      name: "Tire rotation",
      intervalMiles: 7_500,
      lastDoneMileage: 36_000,
    });
    // Due at 43,500, 500 miles past the 43,000 last read: Due Soon.
    expect(await item(app, cookie, tires.id)).toMatchObject({ status: "due_soon" });

    await create(app, cookie, "/api/v1/service-records", { vehicleId, date: "2026-10-15", mileage: 43_800 });

    expect(await get(app, cookie, `/api/v1/vehicles/${vehicleId}`)).toMatchObject({
      latestMileage: { date: "2026-10-15", mileage: 43_800 },
    });
    expect(await item(app, cookie, tires.id)).toMatchObject({ status: "overdue" });
  });

  it("leaves an item done since as it is when an older record is logged for it", async () => {
    const { app, cookie, vehicleId } = await withVehicle();
    const oilChange = await create(app, cookie, "/api/v1/maintenance-items", {
      vehicleId,
      name: "Oil change",
      intervalMonths: 6,
      lastDoneDate: "2026-08-01",
      lastDoneMileage: 42_000,
    });

    const res = await send(app, "POST", "/api/v1/service-records", cookie, {
      vehicleId,
      date: "2026-02-01",
      mileage: 37_000,
      maintenanceItemIds: [oilChange.id],
    });

    expect(await res.json()).toMatchObject({ maintenanceItems: [{ id: oilChange.id }] });
    expect(await item(app, cookie, oilChange.id)).toMatchObject({ lastDoneDate: "2026-08-01", lastDoneMileage: 42_000 });
  });

  it("edits a record: items added are completed, items taken out are left as they are", async () => {
    const { app, cookie, vehicleId } = await withVehicle();
    const oilChange = await create(app, cookie, "/api/v1/maintenance-items", { vehicleId, name: "Oil change", intervalMonths: 6 });
    const filter = await create(app, cookie, "/api/v1/maintenance-items", { vehicleId, name: "Air filter", intervalMonths: 12 });
    const record = await create(app, cookie, "/api/v1/service-records", {
      vehicleId,
      date: "2026-10-01",
      mileage: 43_000,
      maintenanceItemIds: [oilChange.id],
    });

    const res = await send(app, "PATCH", `/api/v1/service-records/${record.id}`, cookie, {
      shop: "Quick Lube",
      maintenanceItemIds: [filter.id],
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ shop: "Quick Lube", maintenanceItems: [{ id: filter.id, name: "Air filter" }] });
    expect(await item(app, cookie, filter.id)).toMatchObject({ lastDoneDate: "2026-10-01", nextDue: { date: "2027-10-01" } });
    expect(await item(app, cookie, oilChange.id)).toMatchObject({ lastDoneDate: "2026-10-01" });
  });

  it("carries a corrected date and mileage over to the items the record last completed", async () => {
    const { app, cookie, vehicleId } = await withVehicle();
    const oilChange = await create(app, cookie, "/api/v1/maintenance-items", {
      vehicleId,
      name: "Oil change",
      intervalMonths: 6,
      intervalMiles: 5_000,
    });
    const wipers = await create(app, cookie, "/api/v1/maintenance-items", { vehicleId, name: "Wipers", intervalMonths: 12 });
    const record = await create(app, cookie, "/api/v1/service-records", {
      vehicleId,
      date: "2026-10-01",
      mileage: 43_000,
      maintenanceItemIds: [oilChange.id, wipers.id],
    });
    // The wipers' last completion is set by hand since, so it's no longer this record's.
    await send(app, "PATCH", `/api/v1/maintenance-items/${wipers.id}`, cookie, { lastDoneDate: "2026-10-05" });

    await send(app, "PATCH", `/api/v1/service-records/${record.id}`, cookie, { date: "2026-09-28", mileage: 42_900 });

    expect(await item(app, cookie, oilChange.id)).toMatchObject({
      lastDoneDate: "2026-09-28",
      lastDoneMileage: 42_900,
      nextDue: { date: "2027-03-28", mileage: 47_900 },
    });
    expect(await item(app, cookie, wipers.id)).toMatchObject({ lastDoneDate: "2026-10-05" });
  });

  it("deletes a record, leaving the items it completed as they are", async () => {
    const { app, cookie, vehicleId } = await withVehicle();
    const oilChange = await create(app, cookie, "/api/v1/maintenance-items", { vehicleId, name: "Oil change", intervalMonths: 6 });
    const record = await create(app, cookie, "/api/v1/service-records", {
      vehicleId,
      date: "2026-10-01",
      mileage: 43_000,
      maintenanceItemIds: [oilChange.id],
    });

    const res = await send(app, "DELETE", `/api/v1/service-records/${record.id}`, cookie);

    expect(res.status).toBe(204);
    expect(await get(app, cookie, "/api/v1/service-records")).toEqual([]);
    expect(await item(app, cookie, oilChange.id)).toMatchObject({ lastDoneDate: "2026-10-01" });
    expect((await send(app, "DELETE", `/api/v1/service-records/${record.id}`, cookie)).status).toBe(404);
  });

  it("drops a deleted item from the records that completed it", async () => {
    const { app, cookie, vehicleId } = await withVehicle();
    const oilChange = await create(app, cookie, "/api/v1/maintenance-items", { vehicleId, name: "Oil change", intervalMonths: 6 });
    await create(app, cookie, "/api/v1/service-records", {
      vehicleId,
      date: "2026-10-01",
      mileage: 43_000,
      maintenanceItemIds: [oilChange.id],
    });

    await send(app, "DELETE", `/api/v1/maintenance-items/${oilChange.id}`, cookie);

    expect(await get(app, cookie, "/api/v1/service-records")).toMatchObject([{ maintenanceItems: [] }]);
  });

  it("refuses a record dated after today", async () => {
    const { app, cookie, vehicleId } = await withVehicle();

    const res = await send(app, "POST", "/api/v1/service-records", cookie, { vehicleId, date: "2026-10-21", mileage: 43_100 });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "service_in_future" });
  });

  it("refuses to complete another Vehicle's item, changing nothing", async () => {
    const { app, cookie, vehicleId } = await withVehicle();
    const truck = await create(app, cookie, "/api/v1/vehicles", { name: "Truck" });
    const truckOil = await create(app, cookie, "/api/v1/maintenance-items", {
      vehicleId: truck.id,
      name: "Oil change",
      intervalMonths: 6,
    });

    const res = await send(app, "POST", "/api/v1/service-records", cookie, {
      vehicleId,
      date: "2026-10-01",
      mileage: 43_000,
      maintenanceItemIds: [truckOil.id],
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "item_not_on_vehicle" });
    expect(await get(app, cookie, "/api/v1/service-records")).toEqual([]);
    expect(await item(app, cookie, truckOil.id)).toMatchObject({ lastDoneDate: null });
  });

  describe("authorization", () => {
    it("needs a signed-in user", async () => {
      const { app } = await setup();

      expect((await app.request("/api/v1/service-records")).status).toBe(401);
    });

    it("won't log a record for another user's Vehicle", async () => {
      const { app, signUp, vehicleId } = await withVehicle();
      const blake = await signUp("Blake", "blake@example.com");

      const res = await send(app, "POST", "/api/v1/service-records", blake, { vehicleId, date: "2026-10-01", mileage: 1 });

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "vehicle_not_found" });
    });

    it("won't complete another user's item from a record of one's own", async () => {
      const { app, signUp, cookie, vehicleId } = await withVehicle();
      const oilChange = await create(app, cookie, "/api/v1/maintenance-items", { vehicleId, name: "Oil change", intervalMonths: 6 });
      const blake = await signUp("Blake", "blake@example.com");
      const jeep = await create(app, blake, "/api/v1/vehicles", { name: "Jeep" });
      const record = await create(app, blake, "/api/v1/service-records", { vehicleId: jeep.id, date: "2026-10-01", mileage: 9 });

      const created = await send(app, "POST", "/api/v1/service-records", blake, {
        vehicleId: jeep.id,
        date: "2026-10-01",
        mileage: 9,
        maintenanceItemIds: [oilChange.id],
      });
      const edited = await send(app, "PATCH", `/api/v1/service-records/${record.id}`, blake, {
        maintenanceItemIds: [oilChange.id],
      });

      expect(created.status).toBe(400);
      expect(edited.status).toBe(400);
      expect(await item(app, cookie, oilChange.id)).toMatchObject({ lastDoneDate: null });
    });

    it("keeps each user's records to themselves, as if another's didn't exist", async () => {
      const { app, signUp, cookie, vehicleId } = await withVehicle();
      const record = await create(app, cookie, "/api/v1/service-records", { vehicleId, date: "2026-10-01", mileage: 43_000 });
      const blake = await signUp("Blake", "blake@example.com");
      const path = `/api/v1/service-records/${record.id}`;

      expect(await get(app, blake, "/api/v1/service-records")).toEqual([]);
      expect(await get(app, blake, `/api/v1/service-records?vehicleId=${vehicleId}`)).toEqual([]);
      expect((await send(app, "PATCH", path, blake, { notes: "Mine now" })).status).toBe(404);
      expect((await send(app, "DELETE", path, blake)).status).toBe(404);
      expect(await get(app, cookie, "/api/v1/service-records")).toMatchObject([{ id: record.id, notes: null }]);
    });

    it("won't move a record to another Vehicle", async () => {
      const { app, cookie, vehicleId } = await withVehicle();
      const record = await create(app, cookie, "/api/v1/service-records", { vehicleId, date: "2026-10-01", mileage: 43_000 });
      const truck = await create(app, cookie, "/api/v1/vehicles", { name: "Truck" });

      const res = await send(app, "PATCH", `/api/v1/service-records/${record.id}`, cookie, { vehicleId: truck.id });

      expect(res.status).toBe(400);
    });
  });
});

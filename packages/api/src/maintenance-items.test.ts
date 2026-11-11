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

/** An item as listed, with nothing given beyond what each test spreads over it. */
const blank = {
  intervalMonths: null,
  intervalMiles: null,
  lastDoneDate: null,
  lastDoneMileage: null,
  dueDate: null,
  dueMileage: null,
};

// Every status is worked out on this day, in UTC until the user saves a time zone.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("/api/v1/maintenance-items", () => {
  it("adds an item repeating from completion, with its next due point worked out from when it was last done", async () => {
    const { app, cookie, vehicleId } = await withVehicle();

    const res = await send(app, "POST", "/api/v1/maintenance-items", cookie, {
      vehicleId,
      name: "  Oil change ",
      intervalMonths: 6,
      intervalMiles: 5_000,
      lastDoneDate: "2026-05-01",
      lastDoneMileage: 38_200,
    });

    expect(res.status).toBe(201);
    const oilChange = {
      ...blank,
      id: expect.any(String),
      vehicleId,
      name: "Oil change",
      repeat: "from_completion",
      intervalMonths: 6,
      intervalMiles: 5_000,
      lastDoneDate: "2026-05-01",
      lastDoneMileage: 38_200,
      // 6 months on is 11 days away, and 43,000 is 200 miles short: Due Soon by both.
      nextDue: { date: "2026-11-01", mileage: 43_200, overridden: false },
      status: "due_soon",
    };
    expect(await res.json()).toEqual(oilChange);
    expect(await get(app, cookie, `/api/v1/maintenance-items?vehicleId=${vehicleId}`)).toEqual([oilChange]);
  });

  it("adds an item on a fixed date, due on the date given", async () => {
    const { app, cookie, vehicleId } = await withVehicle();

    const res = await send(app, "POST", "/api/v1/maintenance-items", cookie, {
      vehicleId,
      name: "Registration renewal",
      repeat: "fixed_date",
      intervalMonths: 12,
      dueDate: "2026-10-15",
    });

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      repeat: "fixed_date",
      nextDue: { date: "2026-10-15", mileage: null, overridden: false },
      status: "overdue",
    });
  });

  it("adds a one-time item, due at its single due point", async () => {
    const { app, cookie, vehicleId } = await withVehicle();

    const res = await send(app, "POST", "/api/v1/maintenance-items", cookie, {
      vehicleId,
      name: "Recall fix",
      repeat: "one_time",
      dueMileage: 50_000,
    });

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      repeat: "one_time",
      nextDue: { date: null, mileage: 50_000, overridden: false },
      status: "not_due",
    });
  });

  it("shows a one-time item that's been done as done, with nothing next due", async () => {
    const { app, cookie, vehicleId } = await withVehicle();

    const res = await send(app, "POST", "/api/v1/maintenance-items", cookie, {
      vehicleId,
      name: "Recall fix",
      repeat: "one_time",
      dueDate: "2026-09-01",
      lastDoneDate: "2026-08-20",
    });

    expect(await res.json()).toMatchObject({ nextDue: null, status: "done" });
  });

  it.each([
    [{ name: "Oil change" }, "Enter how often it's due, in months, miles or both"],
    [{ name: "Registration", repeat: "fixed_date", intervalMonths: 12 }, "Enter the date it next falls due"],
    [
      { name: "Registration", repeat: "fixed_date", intervalMonths: 12, intervalMiles: 10_000, dueDate: "2027-01-01" },
      "An item on a fixed date repeats by date only",
    ],
    [{ name: "Recall fix", repeat: "one_time", intervalMonths: 6, dueDate: "2027-01-01" }, "A one-time item has no interval"],
    [{ name: "Recall fix", repeat: "one_time" }, "Enter when it's due, by date, mileage or both"],
    [{ name: " ", intervalMonths: 6 }, "Enter a name, e.g. Oil change"],
    [{ name: "Oil change", intervalMonths: 0 }, "Enter the date interval in whole months"],
  ])("refuses an item that doesn't fit its repeat mode: %o", async (item, message) => {
    const { app, cookie, vehicleId } = await withVehicle();

    const res = await send(app, "POST", "/api/v1/maintenance-items", cookie, { vehicleId, ...item });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ issues: [{ message }] });
    expect(await get(app, cookie, "/api/v1/maintenance-items")).toEqual([]);
  });

  it("lists items in the order they were added, every Vehicle's or one Vehicle's", async () => {
    const { app, cookie, vehicleId } = await withVehicle();
    const truck = await create(app, cookie, "/api/v1/vehicles", { name: "Truck" });

    for (const name of ["Tire rotation", "Air filter", "Brake inspection"]) {
      await create(app, cookie, "/api/v1/maintenance-items", { vehicleId, name, intervalMiles: 7_500 });
    }
    await create(app, cookie, "/api/v1/maintenance-items", { vehicleId: truck.id, name: "Air filter", intervalMonths: 12 });

    const names = async (path: string) => ((await get(app, cookie, path)) as { name: string }[]).map((item) => item.name);
    expect(await names(`/api/v1/maintenance-items?vehicleId=${vehicleId}`)).toEqual([
      "Tire rotation",
      "Air filter",
      "Brake inspection",
    ]);
    expect(await names("/api/v1/maintenance-items")).toEqual(["Tire rotation", "Air filter", "Brake inspection", "Air filter"]);
  });

  it("edits an item's intervals, and sets and clears a manual override of its next due date", async () => {
    const { app, cookie, vehicleId } = await withVehicle();
    const oilChange = await create(app, cookie, "/api/v1/maintenance-items", {
      vehicleId,
      name: "Oil change",
      intervalMonths: 6,
      lastDoneDate: "2026-05-01",
    });
    const path = `/api/v1/maintenance-items/${oilChange.id}`;

    const edited = await send(app, "PATCH", path, cookie, { intervalMonths: 3 });
    expect(edited.status).toBe(200);
    expect(await edited.json()).toMatchObject({
      intervalMonths: 3,
      nextDue: { date: "2026-08-01", mileage: null, overridden: false },
      status: "overdue",
    });

    const overridden = await send(app, "PATCH", path, cookie, { dueDate: "2027-01-15" });
    expect(await overridden.json()).toMatchObject({
      dueDate: "2027-01-15",
      nextDue: { date: "2027-01-15", mileage: null, overridden: true },
      status: "not_due",
    });

    const cleared = await send(app, "PATCH", path, cookie, { dueDate: null });
    expect(await cleared.json()).toMatchObject({
      dueDate: null,
      nextDue: { date: "2026-08-01", mileage: null, overridden: false },
    });
  });

  it("changes an item's repeat mode when the item fits the new one", async () => {
    const { app, cookie, vehicleId } = await withVehicle();
    const item = await create(app, cookie, "/api/v1/maintenance-items", { vehicleId, name: "Inspection", intervalMonths: 12 });
    const path = `/api/v1/maintenance-items/${item.id}`;

    const refused = await send(app, "PATCH", path, cookie, { repeat: "fixed_date" });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ message: "Enter the date it next falls due" });

    const changed = await send(app, "PATCH", path, cookie, { repeat: "fixed_date", dueDate: "2027-02-28" });
    expect(changed.status).toBe(200);
    expect(await changed.json()).toMatchObject({ repeat: "fixed_date", nextDue: { date: "2027-02-28" } });
  });

  it("forgets when an item was last done once its repeat mode changes, so it isn't done the moment it's one-time", async () => {
    const { app, cookie, vehicleId } = await withVehicle();
    const item = await create(app, cookie, "/api/v1/maintenance-items", {
      vehicleId,
      name: "Brake check",
      intervalMonths: 12,
      lastDoneDate: "2026-01-10",
      lastDoneMileage: 39_000,
    });

    const res = await send(app, "PATCH", `/api/v1/maintenance-items/${item.id}`, cookie, {
      repeat: "one_time",
      intervalMonths: null,
      dueDate: "2027-01-10",
    });

    expect(await res.json()).toMatchObject({
      lastDoneDate: null,
      lastDoneMileage: null,
      nextDue: { date: "2027-01-10", mileage: null, overridden: false },
      status: "not_due",
    });
  });

  it("deletes an item", async () => {
    const { app, cookie, vehicleId } = await withVehicle();
    const item = await create(app, cookie, "/api/v1/maintenance-items", { vehicleId, name: "Wipers", intervalMonths: 12 });

    const res = await send(app, "DELETE", `/api/v1/maintenance-items/${item.id}`, cookie);

    expect(res.status).toBe(204);
    expect(await get(app, cookie, "/api/v1/maintenance-items")).toEqual([]);
    expect((await send(app, "DELETE", `/api/v1/maintenance-items/${item.id}`, cookie)).status).toBe(404);
  });

  it("goes by the user's own due-soon window", async () => {
    const { app, cookie, vehicleId } = await withVehicle();
    const item = await create(app, cookie, "/api/v1/maintenance-items", {
      vehicleId,
      name: "Tire rotation",
      intervalMiles: 7_500,
      lastDoneMileage: 36_000,
    });
    // Due at 43,500: 500 miles away, inside the default window.
    expect(await get(app, cookie, "/api/v1/maintenance-items")).toMatchObject([{ id: item.id, status: "due_soon" }]);

    await send(app, "PATCH", "/api/v1/preferences", cookie, { dueSoonMiles: 300 });

    expect(await get(app, cookie, "/api/v1/maintenance-items")).toMatchObject([{ id: item.id, status: "not_due" }]);
  });

  it("works out due dates on today in the user's time zone", async () => {
    const { app, cookie, vehicleId } = await withVehicle();
    await create(app, cookie, "/api/v1/maintenance-items", {
      vehicleId,
      name: "Registration",
      repeat: "fixed_date",
      intervalMonths: 12,
      dueDate: "2026-10-20",
    });
    // 12:00 UTC on the 20th is already the 21st in Auckland: the due date has passed there.
    expect(await get(app, cookie, "/api/v1/maintenance-items")).toMatchObject([{ status: "due_soon" }]);

    await send(app, "PATCH", "/api/v1/preferences", cookie, { timeZone: "Pacific/Auckland" });

    expect(await get(app, cookie, "/api/v1/maintenance-items")).toMatchObject([{ status: "overdue" }]);
  });

  it("has nothing due on an archived Vehicle", async () => {
    const { app, cookie, vehicleId } = await withVehicle();
    await create(app, cookie, "/api/v1/maintenance-items", {
      vehicleId,
      name: "Registration",
      repeat: "fixed_date",
      intervalMonths: 12,
      dueDate: "2026-01-01",
    });

    await send(app, "PATCH", `/api/v1/vehicles/${vehicleId}`, cookie, { archived: true });

    expect(await get(app, cookie, "/api/v1/maintenance-items")).toMatchObject([
      { nextDue: { date: "2026-01-01" }, status: null },
    ]);
  });

  describe("authorization", () => {
    it("needs a signed-in user", async () => {
      const { app } = await setup();

      expect((await app.request("/api/v1/maintenance-items")).status).toBe(401);
    });

    it("won't add an item to another user's Vehicle", async () => {
      const { app, signUp, vehicleId } = await withVehicle();
      const blake = await signUp("Blake", "blake@example.com");

      const res = await send(app, "POST", "/api/v1/maintenance-items", blake, {
        vehicleId,
        name: "Oil change",
        intervalMonths: 6,
      });

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "vehicle_not_found" });
    });

    it("keeps each user's items to themselves, as if another's didn't exist", async () => {
      const { app, signUp, cookie, vehicleId } = await withVehicle();
      const item = await create(app, cookie, "/api/v1/maintenance-items", { vehicleId, name: "Oil change", intervalMonths: 6 });
      const blake = await signUp("Blake", "blake@example.com");
      const path = `/api/v1/maintenance-items/${item.id}`;

      expect(await get(app, blake, "/api/v1/maintenance-items")).toEqual([]);
      expect(await get(app, blake, `/api/v1/maintenance-items?vehicleId=${vehicleId}`)).toEqual([]);
      expect((await send(app, "PATCH", path, blake, { name: "Mine now" })).status).toBe(404);
      expect((await send(app, "DELETE", path, blake)).status).toBe(404);
      expect(await get(app, cookie, "/api/v1/maintenance-items")).toMatchObject([{ id: item.id, name: "Oil change" }]);
    });

    it("won't move an item to another Vehicle", async () => {
      const { app, cookie, vehicleId } = await withVehicle();
      const item = await create(app, cookie, "/api/v1/maintenance-items", { vehicleId, name: "Oil change", intervalMonths: 6 });
      const truck = await create(app, cookie, "/api/v1/vehicles", { name: "Truck" });

      const res = await send(app, "PATCH", `/api/v1/maintenance-items/${item.id}`, cookie, { vehicleId: truck.id });

      expect(res.status).toBe(400);
    });

    it("answers 404 for an id that can't name an item", async () => {
      const { app, cookie } = await withVehicle();

      expect((await send(app, "PATCH", "/api/v1/maintenance-items/not-an-id", cookie, { name: "x" })).status).toBe(404);
    });
  });
});

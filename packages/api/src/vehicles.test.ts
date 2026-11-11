import { createTestDb } from "@adulting/database/testing";
import { describe, expect, it, vi } from "vitest";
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

async function addVehicle(app: App, cookie: string, body: Record<string, unknown>) {
  return (await (await send(app, "POST", "/api/v1/vehicles", cookie, body)).json()) as Created;
}

async function addReading(app: App, cookie: string, body: { vehicleId: string; date: string; mileage: number }) {
  return (await (await send(app, "POST", "/api/v1/mileage-readings", cookie, body)).json()) as Created;
}

async function get(app: App, cookie: string, path: string) {
  return (await send(app, "GET", path, cookie)).json();
}

/** A Vehicle with no details given. */
const bare = {
  year: null,
  make: null,
  model: null,
  vin: null,
  licensePlate: null,
  purchaseDate: null,
  purchasePriceCents: null,
  archived: false,
  latestMileage: null,
};

describe("/api/v1/vehicles", () => {
  it("adds a Vehicle with its details, listed and shown with no mileage yet", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");

    const res = await send(app, "POST", "/api/v1/vehicles", cookie, {
      name: "  Blue Civic ",
      year: 2019,
      make: "Honda",
      model: "Civic",
      vin: "2HGFC2F69KH512345",
      licensePlate: "ABC 123",
      purchaseDate: "2021-06-15",
      purchasePriceCents: 1_850_000,
    });

    expect(res.status).toBe(201);
    const civic = {
      id: expect.any(String),
      name: "Blue Civic",
      year: 2019,
      make: "Honda",
      model: "Civic",
      vin: "2HGFC2F69KH512345",
      licensePlate: "ABC 123",
      purchaseDate: "2021-06-15",
      purchasePriceCents: 1_850_000,
      archived: false,
      latestMileage: null,
    };
    expect(await res.json()).toEqual(civic);
    const [{ id }] = (await get(app, cookie, "/api/v1/vehicles")) as [Created];
    expect(await get(app, cookie, "/api/v1/vehicles")).toEqual([civic]);
    expect(await get(app, cookie, `/api/v1/vehicles/${id}`)).toEqual({ ...civic, readings: [] });
  });

  it("takes just a name, with blank details as none", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");

    const res = await send(app, "POST", "/api/v1/vehicles", cookie, { name: "Old truck", make: " ", vin: "" });

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: expect.any(String), name: "Old truck", ...bare });
  });

  it("lists Vehicles in the order they were added", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");

    for (const name of ["Zephyr", "Accord", "Miata"]) await addVehicle(app, cookie, { name });

    const vehicles = (await get(app, cookie, "/api/v1/vehicles")) as { name: string }[];
    expect(vehicles.map((vehicle) => vehicle.name)).toEqual(["Zephyr", "Accord", "Miata"]);
    vi.useRealTimers();
  });

  it("edits a Vehicle's details and clears one", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const civic = await addVehicle(app, cookie, { name: "Civic", make: "Honda", licensePlate: "ABC 123" });

    const res = await send(app, "PATCH", `/api/v1/vehicles/${civic.id}`, cookie, {
      name: "Blue Civic",
      year: 2019,
      licensePlate: null,
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ...bare, id: civic.id, name: "Blue Civic", year: 2019, make: "Honda" });
  });

  it("adds a Vehicle with exactly the starting Maintenance Items given, at their chosen intervals", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");

    const res = await send(app, "POST", "/api/v1/vehicles", cookie, {
      name: "Civic",
      maintenanceItems: [
        { name: "Oil change", intervalMonths: 4, intervalMiles: 3_000 },
        { name: "Registration renewal", repeat: "fixed_date", intervalMonths: 12, dueDate: "2027-03-31" },
      ],
    });

    expect(res.status).toBe(201);
    const { id } = (await res.json()) as Created;
    const items = (await get(app, cookie, `/api/v1/maintenance-items?vehicleId=${id}`)) as Record<string, unknown>[];
    expect(items.map(({ name, repeat, intervalMonths, intervalMiles, dueDate }) => ({ name, repeat, intervalMonths, intervalMiles, dueDate }))).toEqual([
      { name: "Oil change", repeat: "from_completion", intervalMonths: 4, intervalMiles: 3_000, dueDate: null },
      { name: "Registration renewal", repeat: "fixed_date", intervalMonths: 12, intervalMiles: null, dueDate: "2027-03-31" },
    ]);
  });

  it("adds no Vehicle when a starting Maintenance Item doesn't fit its repeat mode", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");

    const res = await send(app, "POST", "/api/v1/vehicles", cookie, {
      name: "Civic",
      maintenanceItems: [{ name: "Registration renewal", repeat: "fixed_date", intervalMonths: 12 }],
    });

    expect(res.status).toBe(400);
    expect(await get(app, cookie, "/api/v1/vehicles")).toEqual([]);
  });
});

describe("archiving a Vehicle", () => {
  it("hides it from the active list, keeping its history, until it's unarchived", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const civic = await addVehicle(app, cookie, { name: "Civic" });
    const truck = await addVehicle(app, cookie, { name: "Truck" });
    await addReading(app, cookie, { vehicleId: truck.id, date: "2026-08-01", mileage: 120_000 });

    const archived = await send(app, "PATCH", `/api/v1/vehicles/${truck.id}`, cookie, { archived: true });

    expect(archived.status).toBe(200);
    expect(await archived.json()).toMatchObject({ id: truck.id, archived: true });
    expect(await get(app, cookie, "/api/v1/vehicles")).toMatchObject([{ id: civic.id }]);
    expect(await get(app, cookie, "/api/v1/vehicles?archived=true")).toMatchObject([
      { id: truck.id, archived: true, latestMileage: { date: "2026-08-01", mileage: 120_000 } },
    ]);
    expect(await get(app, cookie, `/api/v1/vehicles/${truck.id}`)).toMatchObject({
      archived: true,
      readings: [{ date: "2026-08-01", mileage: 120_000 }],
    });

    await send(app, "PATCH", `/api/v1/vehicles/${truck.id}`, cookie, { archived: false });

    expect(await get(app, cookie, "/api/v1/vehicles")).toMatchObject([{ id: civic.id }, { id: truck.id, archived: false }]);
    expect(await get(app, cookie, "/api/v1/vehicles?archived=true")).toEqual([]);
  });
});

describe("/api/v1/mileage-readings", () => {
  it("records readings for a Vehicle, shown newest first, with the latest as the Vehicle's mileage", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const civic = await addVehicle(app, cookie, { name: "Civic" });

    const res = await send(app, "POST", "/api/v1/mileage-readings", cookie, {
      vehicleId: civic.id,
      date: "2026-09-01",
      mileage: 41_250,
    });
    await addReading(app, cookie, { vehicleId: civic.id, date: "2026-07-01", mileage: 39_800 });

    expect(res.status).toBe(201);
    const september = { id: expect.any(String), vehicleId: civic.id, date: "2026-09-01", mileage: 41_250 };
    expect(await res.json()).toEqual(september);
    expect(await get(app, cookie, `/api/v1/vehicles/${civic.id}`)).toMatchObject({
      latestMileage: { date: "2026-09-01", mileage: 41_250 },
      readings: [september, { id: expect.any(String), vehicleId: civic.id, date: "2026-07-01", mileage: 39_800 }],
    });
    expect(await get(app, cookie, "/api/v1/vehicles")).toMatchObject([
      { latestMileage: { date: "2026-09-01", mileage: 41_250 } },
    ]);
  });

  it("edits and deletes a reading, and the latest mileage follows", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const civic = await addVehicle(app, cookie, { name: "Civic" });
    const july = await addReading(app, cookie, { vehicleId: civic.id, date: "2026-07-01", mileage: 39_800 });
    const september = await addReading(app, cookie, { vehicleId: civic.id, date: "2026-09-01", mileage: 41_250 });

    const edited = await send(app, "PATCH", `/api/v1/mileage-readings/${july.id}`, cookie, {
      date: "2026-10-01",
      mileage: 42_000,
    });

    expect(edited.status).toBe(200);
    expect(await edited.json()).toEqual({ id: july.id, vehicleId: civic.id, date: "2026-10-01", mileage: 42_000 });
    expect(await get(app, cookie, `/api/v1/vehicles/${civic.id}`)).toMatchObject({
      latestMileage: { date: "2026-10-01", mileage: 42_000 },
      readings: [{ id: july.id }, { id: september.id }],
    });

    expect((await send(app, "DELETE", `/api/v1/mileage-readings/${july.id}`, cookie)).status).toBe(204);
    expect(await get(app, cookie, `/api/v1/vehicles/${civic.id}`)).toMatchObject({
      latestMileage: { date: "2026-09-01", mileage: 41_250 },
      readings: [{ id: september.id }],
    });
    expect((await send(app, "DELETE", `/api/v1/mileage-readings/${july.id}`, cookie)).status).toBe(404);
  });

  it("allows one reading per Vehicle per date", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const civic = await addVehicle(app, cookie, { name: "Civic" });
    const truck = await addVehicle(app, cookie, { name: "Truck" });
    await addReading(app, cookie, { vehicleId: civic.id, date: "2026-08-01", mileage: 40_000 });
    const september = await addReading(app, cookie, { vehicleId: civic.id, date: "2026-09-01", mileage: 41_000 });

    const added = await send(app, "POST", "/api/v1/mileage-readings", cookie, {
      vehicleId: civic.id,
      date: "2026-08-01",
      mileage: 40_100,
    });
    const edited = await send(app, "PATCH", `/api/v1/mileage-readings/${september.id}`, cookie, { date: "2026-08-01" });
    const otherVehicle = await send(app, "POST", "/api/v1/mileage-readings", cookie, {
      vehicleId: truck.id,
      date: "2026-08-01",
      mileage: 1,
    });

    expect(added.status).toBe(409);
    expect(await added.json()).toEqual({
      error: "reading_date_taken",
      message: "This vehicle already has a mileage reading for that date. Edit that one instead.",
    });
    expect(edited.status).toBe(409);
    expect(otherVehicle.status).toBe(201);
    expect(await get(app, cookie, `/api/v1/vehicles/${civic.id}`)).toMatchObject({
      readings: [
        { date: "2026-09-01", mileage: 41_000 },
        { date: "2026-08-01", mileage: 40_000 },
      ],
    });
  });

  it("takes no reading dated after today in the user's time zone", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // Evening of February 28 in Denver, already March 1 in UTC.
    vi.setSystemTime(new Date("2027-03-01T03:00:00Z"));
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const blake = await signUp("Blake", "blake@example.com");
    await send(app, "PATCH", "/api/v1/preferences", avery, { timeZone: "America/Denver" });
    const averysCivic = await addVehicle(app, avery, { name: "Civic" });
    const blakesCivic = await addVehicle(app, blake, { name: "Civic" });
    const today = await addReading(app, avery, { vehicleId: averysCivic.id, date: "2027-02-28", mileage: 40_000 });

    const added = await send(app, "POST", "/api/v1/mileage-readings", avery, {
      vehicleId: averysCivic.id,
      date: "2027-03-01",
      mileage: 40_100,
    });
    const edited = await send(app, "PATCH", `/api/v1/mileage-readings/${today.id}`, avery, { date: "2027-03-01" });
    // With no time zone saved, today is UTC's.
    const utc = await send(app, "POST", "/api/v1/mileage-readings", blake, {
      vehicleId: blakesCivic.id,
      date: "2027-03-01",
      mileage: 1,
    });
    vi.useRealTimers();

    expect(added.status).toBe(400);
    expect(await added.json()).toEqual({
      error: "reading_in_future",
      message: "Enter a date no later than today.",
    });
    expect(edited.status).toBe(400);
    expect(await get(app, avery, `/api/v1/vehicles/${averysCivic.id}`)).toMatchObject({
      readings: [{ id: today.id, date: "2027-02-28", mileage: 40_000 }],
    });
    expect(utc.status).toBe(201);
  });
});

describe("another user's Vehicles and Mileage Readings", () => {
  async function averyAndBlake() {
    const { app, signUp } = await setup();
    const avery = await signUp("Avery", "avery@example.com");
    const blake = await signUp("Blake", "blake@example.com");
    const civic = await addVehicle(app, avery, { name: "Civic" });
    const reading = await addReading(app, avery, { vehicleId: civic.id, date: "2026-08-01", mileage: 40_000 });
    const averysCivic = await get(app, avery, `/api/v1/vehicles/${civic.id}`);
    return { app, avery, blake, civic, reading, averysCivic };
  }

  it("can't be listed or read", async () => {
    const { app, blake, civic } = await averyAndBlake();

    const res = await send(app, "GET", `/api/v1/vehicles/${civic.id}`, blake);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
    expect(await get(app, blake, "/api/v1/vehicles")).toEqual([]);
  });

  it("can't be edited, archived or deleted", async () => {
    const { app, avery, blake, civic, reading, averysCivic } = await averyAndBlake();

    const responses = [
      await send(app, "PATCH", `/api/v1/vehicles/${civic.id}`, blake, { name: "Mine now" }),
      await send(app, "PATCH", `/api/v1/vehicles/${civic.id}`, blake, { archived: true }),
      await send(app, "PATCH", `/api/v1/mileage-readings/${reading.id}`, blake, { mileage: 1 }),
      await send(app, "PATCH", `/api/v1/mileage-readings/${reading.id}`, blake, {}),
      await send(app, "DELETE", `/api/v1/mileage-readings/${reading.id}`, blake),
    ];

    expect(responses.map((res) => res.status)).toEqual([404, 404, 404, 404, 404]);
    expect(await get(app, avery, `/api/v1/vehicles/${civic.id}`)).toEqual(averysCivic);
  });

  it("can't have readings added to them", async () => {
    const { app, avery, blake, civic, averysCivic } = await averyAndBlake();

    const added = await send(app, "POST", "/api/v1/mileage-readings", blake, {
      vehicleId: civic.id,
      date: "2026-09-01",
      mileage: 1,
    });

    expect(added.status).toBe(404);
    expect(await added.json()).toEqual({ error: "vehicle_not_found" });
    expect(await get(app, avery, `/api/v1/vehicles/${civic.id}`)).toEqual(averysCivic);
  });

  it("are only for signed-in users", async () => {
    const { app, civic, reading } = await averyAndBlake();

    const responses = [
      await send(app, "GET", "/api/v1/vehicles", ""),
      await send(app, "GET", `/api/v1/vehicles/${civic.id}`, ""),
      await send(app, "POST", "/api/v1/vehicles", "", { name: "Civic" }),
      await send(app, "PATCH", `/api/v1/vehicles/${civic.id}`, "", { archived: true }),
      await send(app, "POST", "/api/v1/mileage-readings", "", { vehicleId: civic.id, date: "2026-09-01", mileage: 1 }),
      await send(app, "PATCH", `/api/v1/mileage-readings/${reading.id}`, "", { mileage: 1 }),
      await send(app, "DELETE", `/api/v1/mileage-readings/${reading.id}`, ""),
    ];

    expect(responses.map((res) => res.status)).toEqual([401, 401, 401, 401, 401, 401, 401]);
  });
});

describe("invalid Vehicles and readings", () => {
  async function messagesFrom(res: Response) {
    const body = (await res.json()) as { issues: { message: string }[] };
    return body.issues.map((issue) => issue.message);
  }

  it("explains what's wrong with a Vehicle", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");

    const blank = await send(app, "POST", "/api/v1/vehicles", cookie, { name: " " });
    const badValues = await send(app, "POST", "/api/v1/vehicles", cookie, {
      name: "Civic",
      year: 1850,
      vin: "2HGFC2F69KH5123456",
      purchaseDate: "2021-02-30",
      purchasePriceCents: -1,
    });
    const tooNew = await send(app, "POST", "/api/v1/vehicles", cookie, {
      name: "Concept",
      year: new Date().getFullYear() + 2,
    });

    expect(blank.status).toBe(400);
    expect(await messagesFrom(blank)).toEqual(["Enter a vehicle name"]);
    expect(await messagesFrom(badValues)).toEqual([
      "Enter a model year, e.g. 2019",
      "A VIN has at most 17 characters",
      "Enter a purchase date",
      "Enter a purchase price of zero or more",
    ]);
    expect(tooNew.status).toBe(400);
    // A Vehicle is archived only once it exists.
    expect((await send(app, "POST", "/api/v1/vehicles", cookie, { name: "Civic", archived: true })).status).toBe(400);
    expect(await get(app, cookie, "/api/v1/vehicles")).toEqual([]);
  });

  it("explains what's wrong with a reading", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");
    const civic = await addVehicle(app, cookie, { name: "Civic" });
    const reading = await addReading(app, cookie, { vehicleId: civic.id, date: "2026-08-01", mileage: 40_000 });

    const blank = await send(app, "POST", "/api/v1/mileage-readings", cookie, { vehicleId: "", date: "", mileage: "" });
    const badValues = await send(app, "POST", "/api/v1/mileage-readings", cookie, {
      vehicleId: civic.id,
      date: "2026-02-30",
      mileage: 40_000.5,
    });
    const moved = await send(app, "PATCH", `/api/v1/mileage-readings/${reading.id}`, cookie, {
      vehicleId: crypto.randomUUID(),
    });

    expect(blank.status).toBe(400);
    expect(await messagesFrom(blank)).toEqual(["Choose a vehicle", "Enter a date", "Enter the mileage in whole miles"]);
    expect(await messagesFrom(badValues)).toEqual(["Enter a date", "Enter the mileage in whole miles"]);
    // A reading stays with its Vehicle.
    expect(moved.status).toBe(400);
    expect(await get(app, cookie, `/api/v1/vehicles/${civic.id}`)).toMatchObject({ readings: [{ id: reading.id }] });
  });

  it("treats an id that can't exist as not found, and an unknown list filter as invalid", async () => {
    const { app, signUp } = await setup();
    const cookie = await signUp("Avery", "avery@example.com");

    expect((await send(app, "GET", "/api/v1/vehicles/not-an-id", cookie)).status).toBe(404);
    expect((await send(app, "PATCH", "/api/v1/vehicles/not-an-id", cookie, {})).status).toBe(404);
    expect((await send(app, "PATCH", "/api/v1/mileage-readings/not-an-id", cookie, {})).status).toBe(404);
    expect((await send(app, "GET", "/api/v1/vehicles?archived=yes", cookie)).status).toBe(400);
  });
});

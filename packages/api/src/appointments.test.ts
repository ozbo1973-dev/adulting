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

/** A user in Denver with one Vehicle and an oil change on it. */
async function withVehicle() {
  const { app, signUp } = await setup();
  const cookie = await signUp("Avery", "avery@example.com");
  await send(app, "PATCH", "/api/v1/preferences", cookie, { timeZone: "America/Denver" });
  const civic = await create(app, cookie, "/api/v1/vehicles", { name: "Civic" });
  const oilChange = await create(app, cookie, "/api/v1/maintenance-items", {
    vehicleId: civic.id,
    name: "Oil change",
    intervalMonths: 6,
  });
  return { app, signUp, cookie, vehicleId: civic.id, itemId: oilChange.id };
}

// Now is 2026-10-20 06:00 in Denver (12:00 UTC).
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("/api/v1/appointments", () => {
  it("adds an Appointment for a Maintenance Item at a time in the user's time zone", async () => {
    const { app, cookie, vehicleId, itemId } = await withVehicle();

    const res = await send(app, "POST", "/api/v1/appointments", cookie, {
      title: " Oil change ",
      date: "2026-10-28",
      time: "09:30",
      location: "Main St Auto",
      notes: "",
      maintenanceItemId: itemId,
    });

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      id: expect.any(String),
      title: "Oil change",
      date: "2026-10-28",
      time: "09:30",
      timeZone: "America/Denver",
      startsAt: "2026-10-28T15:30:00.000Z",
      location: "Main St Auto",
      notes: null,
      cancelled: false,
      done: false,
      // The user's default Reminders, as they haven't chosen their own.
      reminderMinutes: [1440, 120],
      // An Appointment for an item is for its Vehicle too.
      vehicle: { id: vehicleId, name: "Civic" },
      maintenanceItem: { id: itemId, name: "Oil change" },
      // On no calendar, as none was chosen.
      calendar: null,
    });
  });

  it("lists upcoming Appointments soonest first and past ones latest first, ties in the order added", async () => {
    const { app, cookie } = await withVehicle();
    const add = (title: string, date: string, time: string) =>
      create(app, cookie, "/api/v1/appointments", { title, date, time });
    await add("Dentist", "2026-11-02", "08:00");
    // 05:59 in Denver has just passed; 06:00, now, hasn't.
    await add("Gym intro", "2026-10-20", "05:59");
    await add("Car wash", "2026-10-20", "06:00");
    await add("Haircut", "2026-10-12", "17:15");
    // At the same time as the Dentist, so listed after it.
    await add("Tax advisor", "2026-11-02", "08:00");

    const titles = async (query: string) =>
      ((await get(app, cookie, `/api/v1/appointments${query}`)) as { title: string }[]).map((each) => each.title);

    expect(await titles("?when=upcoming")).toEqual(["Car wash", "Dentist", "Tax advisor"]);
    expect(await titles("?when=past")).toEqual(["Gym intro", "Haircut"]);
    expect(await titles("")).toEqual(["Haircut", "Gym intro", "Car wash", "Dentist", "Tax advisor"]);
  });

  it("edits an Appointment, keeping the time zone it was added in", async () => {
    const { app, cookie } = await withVehicle();
    const dentist = await create(app, cookie, "/api/v1/appointments", { title: "Dentist", date: "2026-10-28", time: "09:30" });
    // The user moves; the Appointment stays at 9:30 in Denver until it's edited...
    await send(app, "PATCH", "/api/v1/preferences", cookie, { timeZone: "America/New_York" });

    const res = await send(app, "PATCH", `/api/v1/appointments/${dentist.id}`, cookie, {
      date: "2026-12-03",
      location: "Elm St Dental",
    });

    // ...and an edit keeps it there: winter time in Denver is UTC-7.
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      title: "Dentist",
      date: "2026-12-03",
      time: "09:30",
      timeZone: "America/Denver",
      startsAt: "2026-12-03T16:30:00.000Z",
      location: "Elm St Dental",
    });
  });

  it("cancels an Appointment, keeping it listed as cancelled, and restores it", async () => {
    const { app, cookie } = await withVehicle();
    const dentist = await create(app, cookie, "/api/v1/appointments", { title: "Dentist", date: "2026-10-28", time: "09:30" });
    const path = `/api/v1/appointments/${dentist.id}`;

    expect(await (await send(app, "PATCH", path, cookie, { cancelled: true })).json()).toMatchObject({ cancelled: true });
    expect(await get(app, cookie, "/api/v1/appointments?when=upcoming")).toMatchObject([{ id: dentist.id, cancelled: true }]);
    expect(await (await send(app, "PATCH", path, cookie, { cancelled: false })).json()).toMatchObject({ cancelled: false });
  });

  it("marks an Appointment done, and not done again", async () => {
    const { app, cookie } = await withVehicle();
    const dentist = await create(app, cookie, "/api/v1/appointments", { title: "Dentist", date: "2026-10-28", time: "09:30" });
    const path = `/api/v1/appointments/${dentist.id}`;

    expect(await get(app, cookie, path)).toMatchObject({ done: false });
    expect(await (await send(app, "PATCH", path, cookie, { done: true })).json()).toMatchObject({ done: true });
    expect(await get(app, cookie, "/api/v1/appointments?when=upcoming")).toMatchObject([{ id: dentist.id, done: true }]);
    expect(await (await send(app, "PATCH", path, cookie, { done: false })).json()).toMatchObject({ done: false });
  });

  it("deletes an Appointment", async () => {
    const { app, cookie } = await withVehicle();
    const dentist = await create(app, cookie, "/api/v1/appointments", { title: "Dentist", date: "2026-10-28", time: "09:30" });
    const path = `/api/v1/appointments/${dentist.id}`;

    expect((await send(app, "DELETE", path, cookie)).status).toBe(204);
    expect(await get(app, cookie, "/api/v1/appointments")).toEqual([]);
    expect((await send(app, "DELETE", path, cookie)).status).toBe(404);
  });

  describe("links", () => {
    it("links a Vehicle alone, and changes or clears the link", async () => {
      const { app, cookie, vehicleId, itemId } = await withVehicle();
      const truck = await create(app, cookie, "/api/v1/vehicles", { name: "Truck" });
      const inspection = await create(app, cookie, "/api/v1/appointments", {
        title: "Inspection",
        date: "2026-10-28",
        time: "09:30",
        vehicleId,
      });
      const path = `/api/v1/appointments/${inspection.id}`;

      expect(await get(app, cookie, path)).toMatchObject({
        title: "Inspection",
        vehicle: { id: vehicleId, name: "Civic" },
        maintenanceItem: null,
      });
      // An item alone brings its Vehicle...
      expect(await (await send(app, "PATCH", path, cookie, { maintenanceItemId: itemId })).json()).toMatchObject({
        vehicle: { id: vehicleId },
        maintenanceItem: { id: itemId },
      });
      // ...and moving to another Vehicle takes the item off too, when both are sent.
      expect(
        await (await send(app, "PATCH", path, cookie, { vehicleId: truck.id, maintenanceItemId: null })).json(),
      ).toMatchObject({ vehicle: { id: truck.id }, maintenanceItem: null });
      expect(
        await (await send(app, "PATCH", path, cookie, { vehicleId: null })).json(),
      ).toMatchObject({ vehicle: null, maintenanceItem: null });
    });

    it("refuses an item of another Vehicle than the one named, changing nothing", async () => {
      const { app, cookie, itemId } = await withVehicle();
      const truck = await create(app, cookie, "/api/v1/vehicles", { name: "Truck" });
      const appointment = { title: "Oil change", date: "2026-10-28", time: "09:30" };
      const inspection = await create(app, cookie, "/api/v1/appointments", { ...appointment, maintenanceItemId: itemId });

      const created = await send(app, "POST", "/api/v1/appointments", cookie, {
        ...appointment,
        vehicleId: truck.id,
        maintenanceItemId: itemId,
      });
      // The item kept can't go with another Vehicle.
      const edited = await send(app, "PATCH", `/api/v1/appointments/${inspection.id}`, cookie, { vehicleId: truck.id });

      expect(created.status).toBe(400);
      expect(await created.json()).toMatchObject({ error: "item_not_on_vehicle" });
      expect(edited.status).toBe(400);
      expect(await get(app, cookie, "/api/v1/appointments")).toMatchObject([{ maintenanceItem: { id: itemId } }]);
    });

    it("keeps an Appointment, and its Vehicle, when its Maintenance Item is deleted", async () => {
      const { app, cookie, vehicleId, itemId } = await withVehicle();
      await create(app, cookie, "/api/v1/appointments", {
        title: "Oil change",
        date: "2026-10-28",
        time: "09:30",
        maintenanceItemId: itemId,
      });

      await send(app, "DELETE", `/api/v1/maintenance-items/${itemId}`, cookie);

      expect(await get(app, cookie, "/api/v1/appointments")).toMatchObject([
        { title: "Oil change", vehicle: { id: vehicleId }, maintenanceItem: null },
      ]);
    });
  });

  describe(".ics download", () => {
    it("downloads an Appointment as a calendar file named for it, timed in UTC", async () => {
      const { app, cookie, itemId } = await withVehicle();
      const oilChange = await create(app, cookie, "/api/v1/appointments", {
        title: "Oil change @ Main St",
        date: "2026-10-28",
        time: "09:30",
        location: "Main St Auto",
        maintenanceItemId: itemId,
      });

      const res = await send(app, "GET", `/api/v1/appointments/${oilChange.id}/ics`, cookie);

      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
      expect(res.headers.get("content-disposition")).toBe('attachment; filename="oil-change-main-st.ics"');
      const lines = (await res.text()).split("\r\n");
      expect(lines).toContain(`UID:${oilChange.id}@adulting`);
      expect(lines).toContain("DTSTART:20261028T153000Z");
      expect(lines).toContain("SUMMARY:Oil change @ Main St");
      expect(lines).toContain("DESCRIPTION:For Civic: Oil change");
    });

    it("is a one-off copy: a later edit shows in the next download only", async () => {
      const { app, cookie } = await withVehicle();
      const dentist = await create(app, cookie, "/api/v1/appointments", { title: "Dentist", date: "2026-10-28", time: "09:30" });
      const path = `/api/v1/appointments/${dentist.id}`;
      const first = await (await send(app, "GET", `${path}/ics`, cookie)).text();

      await send(app, "PATCH", path, cookie, { time: "14:00" });

      expect(first).toContain("DTSTART:20261028T153000Z");
      expect(await (await send(app, "GET", `${path}/ics`, cookie)).text()).toContain("DTSTART:20261028T200000Z");
    });
  });

  describe("validation", () => {
    it.each([
      [{ title: " ", date: "2026-10-28", time: "09:30" }, "Enter a title, e.g. Oil change"],
      [{ title: "Dentist", date: "2026-02-30", time: "09:30" }, "Enter the date of the appointment"],
      [{ title: "Dentist", date: "2026-10-28", time: "9:30am" }, "Enter the time of the appointment, e.g. 09:30"],
      [{ title: "Dentist", date: "2026-10-28", time: "09:30", notes: "x".repeat(1_001) }, "Use at most 1000 characters for the notes"],
      [{ title: "Dentist", date: "2026-10-28", time: "09:30", repeat: "weekly" }, expect.any(String)],
    ])("refuses %j", async (body, message) => {
      const { app, cookie } = await withVehicle();

      const res = await send(app, "POST", "/api/v1/appointments", cookie, body);

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: "invalid_body", issues: [{ message }] });
    });

    it("refuses a filter it doesn't know", async () => {
      const { app, cookie } = await withVehicle();

      expect((await send(app, "GET", "/api/v1/appointments?when=tomorrow", cookie)).status).toBe(400);
    });
  });

  describe("authorization", () => {
    it("needs a signed-in user", async () => {
      const { app } = await setup();

      expect((await app.request("/api/v1/appointments")).status).toBe(401);
    });

    it("keeps each user's Appointments to themselves, as if another's didn't exist", async () => {
      const { app, signUp, cookie } = await withVehicle();
      const dentist = await create(app, cookie, "/api/v1/appointments", { title: "Dentist", date: "2026-10-28", time: "09:30" });
      const blake = await signUp("Blake", "blake@example.com");
      const path = `/api/v1/appointments/${dentist.id}`;

      expect(await get(app, blake, "/api/v1/appointments")).toEqual([]);
      expect((await send(app, "GET", path, blake)).status).toBe(404);
      expect((await send(app, "GET", `${path}/ics`, blake)).status).toBe(404);
      expect((await send(app, "PATCH", path, blake, { title: "Mine now" })).status).toBe(404);
      expect((await send(app, "DELETE", path, blake)).status).toBe(404);
      expect(await get(app, cookie, path)).toMatchObject({ title: "Dentist" });
    });

    it("won't link another user's Vehicle or Maintenance Item", async () => {
      const { app, signUp, vehicleId, itemId } = await withVehicle();
      const blake = await signUp("Blake", "blake@example.com");
      const appointment = { title: "Oil change", date: "2026-10-28", time: "09:30" };
      const own = await create(app, blake, "/api/v1/appointments", appointment);

      const responses = [
        await send(app, "POST", "/api/v1/appointments", blake, { ...appointment, vehicleId }),
        await send(app, "POST", "/api/v1/appointments", blake, { ...appointment, maintenanceItemId: itemId }),
        await send(app, "PATCH", `/api/v1/appointments/${own.id}`, blake, { vehicleId }),
        await send(app, "PATCH", `/api/v1/appointments/${own.id}`, blake, { maintenanceItemId: itemId }),
      ];

      for (const res of responses) {
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({ error: "link_not_found" });
      }
      expect(await get(app, blake, "/api/v1/appointments")).toMatchObject([{ vehicle: null, maintenanceItem: null }]);
    });
  });
});

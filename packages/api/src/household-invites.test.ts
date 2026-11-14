import { schema } from "@adulting/database";
import { createTestDb } from "@adulting/database/testing";
import { GOOGLE_CALENDAR_SCOPES } from "@adulting/validation";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import type { Appointment } from "./appointments";
import { createAuth } from "./auth";
import type { CalendarConnections } from "./calendar-connections";
import type { Email } from "./email";
import { connectCalendar, fakeGoogle } from "./fake-google";
import { describeInvite } from "./household-invites";
import { householdOf } from "./households";
import { cookiesFrom, linkIn, origin, post, testSecret } from "./test-helpers";

const password = "correct horse battery";
const farAway = { date: "2099-10-28", time: "09:30" };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type HouseholdBody = {
  role: "owner" | "partner";
  members: { userId: string; name: string; email: string; role: "owner" | "partner" }[];
  invites: { id: string; email: string; expiresAt: string }[];
};

async function setup() {
  const db = await createTestDb();
  const outbox: Email[] = [];
  const sendEmail = async (email: Email) => {
    outbox.push(email);
  };
  const auth = createAuth({
    db,
    baseURL: origin,
    secret: testSecret,
    sendEmail,
    socialProviders: { google: { clientId: "google-client", clientSecret: "google-secret" } },
    googleCalendarEnabled: true,
  });
  const app = createApp({
    getDb: () => db,
    getAuth: () => auth,
    getInviteMail: () => ({ sendEmail, appUrl: origin }),
    isGoogleCalendarEnabled: () => true,
  });

  async function signIn(email: string) {
    const res = await post(app, "/api/auth/sign-in/email", { email, password });
    const { user } = (await res.json()) as { user: { id: string } };
    return { id: user.id, email, cookie: cookiesFrom(res) };
  }

  /** Signs up and verifies a user, returning their id and session cookie. */
  async function signUp(name: string, email: string) {
    await post(app, "/api/auth/sign-up/email", { name, email, password });
    await app.request(linkIn(outbox.at(-1)));
    return signIn(email);
  }

  const request = (method: string, path: string, cookie: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json", origin, cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  const invite = (cookie: string, email: string) => request("POST", "/api/v1/household/invites", cookie, { email });
  const householdSeenBy = async (cookie: string) => (await (await request("GET", "/api/v1/household", cookie)).json()) as HouseholdBody;

  /** The token of the latest link emailed. */
  const latestToken = () => linkIn(outbox.at(-1)).split("/invite/")[1]!;

  const accept = (cookie: string, token: string, confirmed = false) =>
    request("POST", "/api/v1/household/invites/accept", cookie, { token, confirmed });

  /** Invites `person` from the Owner `owner`, returning the invite's token. */
  async function invited(owner: { cookie: string }, email: string) {
    expect((await invite(owner.cookie, email)).status).toBe(201);
    return latestToken();
  }

  const addVehicle = async (cookie: string) => {
    const res = await request("POST", "/api/v1/vehicles", cookie, { name: "Civic" });
    expect(res.status).toBe(201);
    return (await res.json()) as { id: string };
  };

  const avery = await signUp("Avery", "avery@example.com");
  return { app, db, outbox, signIn, signUp, request, invite, invited, householdSeenBy, latestToken, accept, addVehicle, avery };
}

/** Avery, with Blake in her Household as a Partner. */
async function withPartner() {
  const context = await setup();
  const blake = await context.signUp("Blake", "blake@example.com");
  const token = await context.invited(context.avery, "blake@example.com");
  expect((await context.accept(blake.cookie, token)).status).toBe(200);
  return { ...context, blake };
}

describe("inviting a Partner", () => {
  it("emails the address a link and shows the invite pending, expiring in 7 days", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-01T12:00:00Z") });
    const { avery, invite, outbox, householdSeenBy } = await setup();

    const res = await invite(avery.cookie, "Blake@Example.com");

    expect(res.status).toBe(201);
    expect(outbox.at(-1)).toMatchObject({ to: "blake@example.com" });
    expect(outbox.at(-1)!.text).toContain("Avery");
    expect(linkIn(outbox.at(-1))).toMatch(/^\/invite\/[\w-]{40,}$/);
    expect((await householdSeenBy(avery.cookie)).invites).toEqual([
      { id: expect.any(String), email: "blake@example.com", expiresAt: "2026-11-08T12:00:00.000Z" },
    ]);
  });

  it("keeps only the token's hash", async () => {
    const { avery, db, invited } = await setup();

    const token = await invited(avery, "blake@example.com");

    const [row] = await db.select().from(schema.householdInvite);
    expect(row!.tokenHash).not.toBe(token);
  });

  it("is refused for someone already in the Household", async () => {
    const { avery, invite } = await withPartner();

    const res = await invite(avery.cookie, "BLAKE@example.com");

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "already_in_household" });
  });

  it("is refused for the Owner's own address", async () => {
    const { avery, invite } = await setup();

    expect((await invite(avery.cookie, "avery@example.com")).status).toBe(409);
  });

  it("is refused for an address with a pending invite", async () => {
    const { avery, invite, invited } = await setup();
    await invited(avery, "blake@example.com");

    const res = await invite(avery.cookie, "blake@example.com");

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "already_invited" });
  });

  it("can be made again once the earlier invite has expired", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-01T12:00:00Z") });
    const { invite, invited, signIn, avery } = await setup();
    await invited(avery, "blake@example.com");

    vi.setSystemTime(new Date("2026-11-08T12:00:01Z"));
    const again = await signIn("avery@example.com");

    expect((await invite(again.cookie, "blake@example.com")).status).toBe(201);
  });

  it("is refused to a Partner, as are resending and cancelling, who still sees the list", async () => {
    const { avery, blake, invite, invited, request, householdSeenBy } = await withPartner();
    await invited(avery, "carol@example.com");
    const { id } = (await householdSeenBy(avery.cookie)).invites[0]!;

    for (const res of [
      await invite(blake.cookie, "dana@example.com"),
      await request("POST", `/api/v1/household/invites/${id}/resend`, blake.cookie),
      await request("DELETE", `/api/v1/household/invites/${id}`, blake.cookie),
    ]) {
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: "owner_only" });
    }
    const seen = await householdSeenBy(blake.cookie);
    expect(seen).toMatchObject({ role: "partner", invites: [{ email: "carol@example.com" }] });
    expect(seen.members).toEqual([
      { userId: expect.any(String), name: "Avery", email: "avery@example.com", role: "owner" },
      { userId: expect.any(String), name: "Blake", email: "blake@example.com", role: "partner" },
    ]);
  });
});

describe("the Household's people", () => {
  it("are listed with the Owner first, then by name", async () => {
    const { avery, signUp, invited, accept, householdSeenBy } = await withPartner();
    const aaron = await signUp("Aaron", "aaron@example.com");
    expect((await accept(aaron.cookie, await invited(avery, "aaron@example.com"))).status).toBe(200);

    const { members } = await householdSeenBy(aaron.cookie);

    expect(members.map(({ name }) => name)).toEqual(["Avery", "Aaron", "Blake"]);
  });
});

describe("resending and cancelling an invite", () => {
  it("resending sends a new link, restarts the 7 days and stops the old link", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-01T12:00:00Z") });
    const { avery, invited, request, householdSeenBy, latestToken, signUp, accept } = await setup();
    const oldToken = await invited(avery, "blake@example.com");
    const { id } = (await householdSeenBy(avery.cookie)).invites[0]!;

    vi.setSystemTime(new Date("2026-11-03T12:00:00Z"));
    const res = await request("POST", `/api/v1/household/invites/${id}/resend`, avery.cookie);

    expect(res.status).toBe(200);
    expect(latestToken()).not.toBe(oldToken);
    expect((await householdSeenBy(avery.cookie)).invites[0]).toMatchObject({ expiresAt: "2026-11-10T12:00:00.000Z" });
    const blake = await signUp("Blake", "blake@example.com");
    expect((await accept(blake.cookie, oldToken)).status).toBe(410);
  });

  it("cancelling stops its link and takes it off the list", async () => {
    const { avery, invited, request, householdSeenBy, signUp, accept } = await setup();
    const token = await invited(avery, "blake@example.com");
    const { id } = (await householdSeenBy(avery.cookie)).invites[0]!;

    expect((await request("DELETE", `/api/v1/household/invites/${id}`, avery.cookie)).status).toBe(204);

    expect((await householdSeenBy(avery.cookie)).invites).toEqual([]);
    const blake = await signUp("Blake", "blake@example.com");
    const res = await accept(blake.cookie, token);
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({ error: "invite_unusable" });
  });

  it("can't be done to another Household's invite", async () => {
    const { avery, invited, request, householdSeenBy, signUp } = await setup();
    await invited(avery, "carol@example.com");
    const { id } = (await householdSeenBy(avery.cookie)).invites[0]!;
    const blake = await signUp("Blake", "blake@example.com");

    expect((await request("DELETE", `/api/v1/household/invites/${id}`, blake.cookie)).status).toBe(404);
    expect((await request("POST", `/api/v1/household/invites/${id}/resend`, blake.cookie)).status).toBe(404);
  });
});

describe("the link", () => {
  it("is refused once it has expired", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-01T12:00:00Z") });
    const { avery, invited, signUp, signIn, accept } = await setup();
    await signUp("Blake", "blake@example.com");
    const token = await invited(avery, "blake@example.com");

    vi.setSystemTime(new Date("2026-11-08T12:00:01Z"));
    const blake = await signIn("blake@example.com");

    expect((await accept(blake.cookie, token)).status).toBe(410);
  });

  it("is refused once it has been used", async () => {
    const { avery, invited, signUp, accept, signIn } = await setup();
    const blake = await signUp("Blake", "blake@example.com");
    const token = await invited(avery, "blake@example.com");
    await accept(blake.cookie, token);
    const again = await signIn("blake@example.com");

    expect((await accept(again.cookie, token)).status).toBe(410);
  });

  it("is refused for a different email, saying which it's for", async () => {
    const { avery, invited, signUp, accept } = await setup();
    const carol = await signUp("Carol", "carol@example.com");
    const token = await invited(avery, "blake@example.com");

    const res = await accept(carol.cookie, token);

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "wrong_email", message: expect.stringContaining("blake@example.com") });
  });

  it("is refused while the email is unverified", async () => {
    const { avery, invited, signUp, accept, db } = await setup();
    const blake = await signUp("Blake", "blake@example.com");
    const token = await invited(avery, "blake@example.com");
    await db.update(schema.user).set({ emailVerified: false }).where(eq(schema.user.id, blake.id));

    const res = await accept(blake.cookie, token);

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "email_not_verified" });
  });

  it("describes itself to the invite page, signed in or out", async () => {
    const { avery, invited, signUp, db } = await setup();
    const blake = await signUp("Blake", "blake@example.com");
    const token = await invited(avery, "blake@example.com");

    expect(await describeInvite(db, token, undefined)).toMatchObject({ status: "sign_in", email: "blake@example.com", ownerName: "Avery" });
    expect(await describeInvite(db, token, { id: blake.id, email: "blake@example.com", emailVerified: true })).toMatchObject({
      status: "ready",
      warning: null,
    });
    expect(await describeInvite(db, "not-a-token", undefined)).toEqual({ status: "unusable" });
  });
});

describe("joining", () => {
  it("lets a new person who signs up from the link join as a Partner", async () => {
    const { avery, invited, signUp, accept, householdSeenBy, db } = await setup();
    const token = await invited(avery, "blake@example.com");

    const blake = await signUp("Blake", "blake@example.com");
    const res = await accept(blake.cookie, token);

    expect(res.status).toBe(200);
    expect(await householdOf(db, blake.id)).toEqual({ id: (await householdOf(db, avery.id))!.id, role: "partner" });
    expect((await householdSeenBy(avery.cookie)).invites).toEqual([]);
  });

  it("deletes the invitee's emptied Household, with no warning, when it has no records", async () => {
    const { avery, invited, signUp, accept, request, db } = await setup();
    const blake = await signUp("Blake", "blake@example.com");
    const own = (await householdOf(db, blake.id))!.id;
    // Looking at the Budget creates it, which is no record of theirs.
    await request("GET", "/api/v1/budget", blake.cookie);
    const token = await invited(avery, "blake@example.com");

    expect((await accept(blake.cookie, token)).status).toBe(200);
    expect(await db.select().from(schema.household).where(eq(schema.household.id, own))).toEqual([]);
  });

  it("gives no warning for an invitee whose Household holds only past Reminders", async () => {
    const { avery, invited, signUp, db } = await setup();
    const blake = await signUp("Blake", "blake@example.com");
    const own = (await householdOf(db, blake.id))!.id;
    await db.insert(schema.reminder).values({ userId: blake.id, householdId: own, deliveryKey: "past", title: "Past", body: "..." });
    const token = await invited(avery, "blake@example.com");

    expect(await describeInvite(db, token, { id: blake.id, email: "blake@example.com", emailVerified: true })).toMatchObject({
      status: "ready",
      warning: null,
    });
  });

  it("asks an invitee with records to confirm, and only then deletes them", async () => {
    const { avery, invited, signUp, accept, addVehicle, db } = await setup();
    const blake = await signUp("Blake", "blake@example.com");
    await addVehicle(blake.cookie);
    const own = (await householdOf(db, blake.id))!.id;
    const token = await invited(avery, "blake@example.com");

    const unconfirmed = await accept(blake.cookie, token);

    expect(unconfirmed.status).toBe(409);
    expect(await unconfirmed.json()).toMatchObject({ error: "confirmation_required" });
    expect(await db.select().from(schema.vehicle)).toHaveLength(1);
    expect(await householdOf(db, blake.id)).toEqual({ id: own, role: "owner" });
    expect(await describeInvite(db, token, { id: blake.id, email: "blake@example.com", emailVerified: true })).toMatchObject({
      status: "ready",
      warning: "delete_records",
    });

    expect((await accept(blake.cookie, token, true)).status).toBe(200);

    expect(await db.select().from(schema.vehicle)).toEqual([]);
    expect(await db.select().from(schema.household).where(eq(schema.household.id, own))).toEqual([]);
    expect((await householdOf(db, blake.id))?.role).toBe("partner");
  });

  it("keeps the invitee's profile and personal settings", async () => {
    const { avery, invited, signUp, accept, request } = await setup();
    const blake = await signUp("Blake", "blake@example.com");
    await request("PATCH", "/api/v1/preferences", blake.cookie, { timeZone: "Europe/London" });
    const token = await invited(avery, "blake@example.com");

    await accept(blake.cookie, token);

    const preferences = (await (await request("GET", "/api/v1/preferences", blake.cookie)).json()) as { timeZone: string };
    expect(preferences.timeZone).toBe("Europe/London");
    const me = (await (await request("GET", "/api/v1/me", blake.cookie)).json()) as { name: string };
    expect(me.name).toBe("Blake");
  });

  it("refuses an Owner with Partners", async () => {
    const { avery, signUp, invited, accept, db } = await withPartner();
    const carol = await signUp("Carol", "carol@example.com");
    const token = await invited(carol, "avery@example.com");

    const res = await accept(avery.cookie, token, true);

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "has_partners" });
    expect((await householdOf(db, avery.id))?.role).toBe("owner");
    expect(await describeInvite(db, token, { id: avery.id, email: "avery@example.com", emailVerified: true })).toMatchObject({
      status: "has_partners",
    });
  });

  it("has a Partner elsewhere leave that Household, with no copy, after confirming", async () => {
    const { avery, blake, signUp, invited, accept, addVehicle, db, householdSeenBy } = await withPartner();
    await addVehicle(avery.cookie);
    const carol = await signUp("Carol", "carol@example.com");
    const token = await invited(carol, "blake@example.com");

    const unconfirmed = await accept(blake.cookie, token);
    expect(unconfirmed.status).toBe(409);
    expect(await describeInvite(db, token, { id: blake.id, email: "blake@example.com", emailVerified: true })).toMatchObject({
      warning: "leave_household",
    });

    expect((await accept(blake.cookie, token, true)).status).toBe(200);

    expect(await householdOf(db, blake.id)).toEqual({ id: (await householdOf(db, carol.id))!.id, role: "partner" });
    expect(await db.select().from(schema.vehicle)).toHaveLength(1);
    expect((await householdSeenBy(avery.cookie)).members.map(({ name }) => name)).toEqual(["Avery"]);
  });

  it("removes a Partner's Reminders of the Household they leave", async () => {
    const { blake, signUp, invited, accept, db } = await withPartner();
    await db.insert(schema.reminder).values({
      userId: blake.id,
      householdId: (await householdOf(db, blake.id))!.id,
      deliveryKey: "k",
      title: "T",
      body: "B",
    });
    const carol = await signUp("Carol", "carol@example.com");
    const token = await invited(carol, "blake@example.com");

    await accept(blake.cookie, token, true);

    expect(await db.select().from(schema.reminder)).toEqual([]);
  });

  it("gives the new Partner the Household's upcoming Reminders, dated from when they joined", async () => {
    const { avery, invited, signUp, accept, request, db } = await setup();
    const blake = await signUp("Blake", "blake@example.com");
    const res = await request("POST", "/api/v1/appointments", avery.cookie, { title: "Dentist", ...farAway, reminderMinutes: [60] });
    expect(res.status).toBe(201);
    const token = await invited(avery, "blake@example.com");

    await accept(blake.cookie, token);

    const deliveries = await db.select().from(schema.reminderDelivery).where(eq(schema.reminderDelivery.userId, blake.id));
    // At his own lead times, 1 day and 2 hours before by default.
    expect(deliveries).toHaveLength(2);
    const [member] = await db.select().from(schema.householdMember).where(eq(schema.householdMember.userId, blake.id));
    expect(member!.createdAt.getTime()).toBeLessThanOrEqual(deliveries[0]!.sendAt.getTime());
  });

  it("stamps the join from the app's clock", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-01T12:00:00Z") });
    const { avery, invited, signUp, accept, db } = await setup();
    const blake = await signUp("Blake", "blake@example.com");
    const token = await invited(avery, "blake@example.com");

    vi.setSystemTime(new Date("2026-11-02T08:00:00Z"));
    await accept(blake.cookie, token);

    const [member] = await db.select().from(schema.householdMember).where(eq(schema.householdMember.userId, blake.id));
    expect(member!.createdAt.toISOString()).toBe("2026-11-02T08:00:00.000Z");
  });
});

describe("after joining", () => {
  it("the Partner sees and changes the Household's Budget, Vehicles, Appointments and Due Dates", async () => {
    const { avery, blake, request } = await withPartner();
    const vehicle = await (await request("POST", "/api/v1/vehicles", avery.cookie, { name: "Civic" })).json() as { id: string };
    const appointment = await (await request("POST", "/api/v1/appointments", avery.cookie, { title: "Dentist", ...farAway })).json() as { id: string };
    const collection = await (await request("POST", "/api/v1/collections", avery.cookie, { name: "Banks" })).json() as { id: string };
    const checking = await (await request("POST", "/api/v1/accounts", avery.cookie, { name: "Checking", type: "checking", collectionId: collection.id })).json() as { id: string };
    const dueDate = await (await request("POST", "/api/v1/due-dates", avery.cookie, { title: "Rent", date: "2099-01-01", repeat: "monthly", accountId: checking.id })).json() as { id?: string };

    expect((await request("PATCH", `/api/v1/vehicles/${vehicle.id}`, blake.cookie, { name: "Accord" })).status).toBe(200);
    expect((await request("PATCH", `/api/v1/appointments/${appointment.id}`, blake.cookie, { title: "Dentist 2" })).status).toBe(200);
    expect((await request("PATCH", `/api/v1/collections/${collection.id}`, blake.cookie, { name: "Cash" })).status).toBe(200);
    expect(dueDate.id, "the Due Date was added").toBeDefined();
    expect((await request("PATCH", `/api/v1/due-dates/${dueDate.id}`, blake.cookie, { title: "Mortgage" })).status).toBe(200);
  });

  it("a Partner can't change the due-soon window but can change their own time zone and Reminder emails", async () => {
    const { avery, blake, request } = await withPartner();

    const refused = await request("PATCH", "/api/v1/preferences", blake.cookie, { dueSoonDays: 7 });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: "owner_only" });
    expect((await request("PATCH", "/api/v1/preferences", blake.cookie, { dueSoonMiles: 50 })).status).toBe(403);
    const own = await request("PATCH", "/api/v1/preferences", blake.cookie, { timeZone: "Europe/London", dueDateReminderEmails: false });
    expect(own.status).toBe(200);
    expect(await own.json()).toMatchObject({ timeZone: "Europe/London", dueDateReminderEmails: false });
    expect((await request("PATCH", "/api/v1/preferences", avery.cookie, { dueSoonDays: 7 })).status).toBe(200);
  });
});

describe("Calendar Events on joining", () => {
  const calendar = { id: "blake@gmail.com", summary: "Blake", accessRole: "owner", primary: true };

  /** Blake, with his own Household and one Appointment on his Google Calendar; Avery invites him. */
  async function blakeOnCalendar() {
    const context = await setup();
    const google = fakeGoogle();
    google.willGrant(GOOGLE_CALENDAR_SCOPES);
    google.connectsAs({ sub: "google-456", email: "blake@gmail.com", name: "Blake" });
    google.hasCalendars([calendar]);
    const blake = await context.signUp("Blake", "blake@example.com");
    await connectCalendar(context.app, blake.cookie);
    const connections = (await (await context.request("GET", "/api/v1/calendars", blake.cookie)).json()) as CalendarConnections;
    const accountId = connections.accounts[0]!.accountId;
    const add = async (title: string) => {
      const res = await context.request("POST", "/api/v1/appointments", blake.cookie, {
        title,
        ...farAway,
        calendar: { accountId, calendarId: calendar.id },
      });
      expect(res.status).toBe(201);
      return (await res.json()) as Appointment;
    };
    const token = await context.invited(context.avery, "blake@example.com");
    return { ...context, google, blake, accountId, add, token };
  }

  it("deletes the invitee's own Calendar Events through the provider, and leaves no rows behind", async () => {
    const { google, blake, add, accept, token, db } = await blakeOnCalendar();
    await add("Haircut");
    expect(google.events()).toEqual([expect.objectContaining({ status: "confirmed" })]);

    expect((await accept(blake.cookie, token, true)).status).toBe(200);

    expect(google.events()).toEqual([expect.objectContaining({ status: "cancelled" })]);
    expect(await db.select().from(schema.calendarEvent)).toEqual([]);
  });

  it("leaves no row behind for an Appointment cancelled earlier, whose event is already gone", async () => {
    const { blake, add, accept, token, db, request } = await blakeOnCalendar();
    const appointment = await add("Haircut");
    await request("PATCH", `/api/v1/appointments/${appointment.id}`, blake.cookie, { cancelled: true });

    await accept(blake.cookie, token, true);

    expect(await db.select().from(schema.calendarEvent)).toEqual([]);
  });

  it("retries a delete the provider failed once they've joined, on a later change", async () => {
    const { google, blake, avery, add, accept, token, db, request } = await blakeOnCalendar();
    await add("Haircut");
    google.failNextEventRequests(500);

    await accept(blake.cookie, token, true);

    expect(await db.select().from(schema.calendarEvent)).toEqual([expect.objectContaining({ state: "failed" })]);
    const added = await (await request("POST", "/api/v1/appointments", avery.cookie, { title: "Dentist", ...farAway })).json() as { id: string };
    await request("DELETE", `/api/v1/appointments/${added.id}`, blake.cookie);
    expect(google.events()).toEqual([expect.objectContaining({ status: "cancelled" })]);
  });

  /** Blake, a Partner of Avery's with an Appointment of hers on his calendar, invited by Carol. */
  async function partnerOnCalendar() {
    const context = await setup();
    const google = fakeGoogle();
    google.willGrant(GOOGLE_CALENDAR_SCOPES);
    google.connectsAs({ sub: "google-456", email: "blake@gmail.com", name: "Blake" });
    google.hasCalendars([calendar]);
    const blake = await context.signUp("Blake", "blake@example.com");
    await connectCalendar(context.app, blake.cookie);
    const accountId = ((await (await context.request("GET", "/api/v1/calendars", blake.cookie)).json()) as CalendarConnections).accounts[0]!.accountId;
    const toAverys = await context.invited(context.avery, "blake@example.com");
    await context.accept(blake.cookie, toAverys);
    const appointment = await (
      await context.request("POST", "/api/v1/appointments", blake.cookie, { title: "Haircut", ...farAway, calendar: { accountId, calendarId: calendar.id } })
    ).json() as Appointment;
    const carol = await context.signUp("Carol", "carol@example.com");
    const token = await context.invited(carol, "blake@example.com");
    return { ...context, google, blake, carol, appointment, token };
  }

  it("deletes a leaving Partner's event through the provider, leaving the Appointment on no calendar", async () => {
    const { google, blake, avery, appointment, token, accept, request, db } = await partnerOnCalendar();

    await accept(blake.cookie, token, true);

    expect(google.events()).toEqual([expect.objectContaining({ status: "cancelled", summary: "Haircut" })]);
    expect(await db.select().from(schema.calendarEvent)).toEqual([]);
    const edited = (await (await request("PATCH", `/api/v1/appointments/${appointment.id}`, avery.cookie, { title: "Haircut 2" })).json()) as Appointment;
    expect(edited.calendar).toBeNull();
  });

  it("doesn't delete a leaving Partner's event again when it's already gone, and leaves no row behind", async () => {
    const { google, blake, appointment, token, accept, request, db } = await partnerOnCalendar();
    await request("PATCH", `/api/v1/appointments/${appointment.id}`, blake.cookie, { cancelled: true });
    expect(await db.select().from(schema.calendarEvent)).toEqual([expect.objectContaining({ op: "delete", state: "done" })]);
    const requestsBefore = google.eventRequests.length;

    expect((await accept(blake.cookie, token, true)).status).toBe(200);

    expect(google.eventRequests.length).toBe(requestsBefore);
    expect(await db.select().from(schema.calendarEvent)).toEqual([]);
  });

  it("keeps track of a leaving Partner's event the provider failed to delete, and retries it", async () => {
    const { google, blake, carol, token, accept, request, db } = await partnerOnCalendar();
    google.failNextEventRequests(500);

    await accept(blake.cookie, token, true);

    expect(await db.select().from(schema.calendarEvent)).toEqual([expect.objectContaining({ state: "failed", op: "delete", wanted: false })]);
    expect(google.events()).toEqual([expect.objectContaining({ status: "confirmed" })]);

    // Any later change among the Appointments of the Household they're in now.
    const added = (await (await request("POST", "/api/v1/appointments", carol.cookie, { title: "Dentist", ...farAway })).json()) as { id: string };
    await request("DELETE", `/api/v1/appointments/${added.id}`, blake.cookie);

    expect(google.events()).toEqual([expect.objectContaining({ status: "cancelled" })]);
    expect(await db.select().from(schema.calendarEvent)).toEqual([]);
  });
});

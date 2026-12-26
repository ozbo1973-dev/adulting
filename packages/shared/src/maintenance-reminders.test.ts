import { describe, expect, it } from "vitest";
import { maintenanceReminder, maintenanceReminderSends, type RemindedMaintenanceItem } from "./maintenance-reminders";

const registration: RemindedMaintenanceItem = {
  id: "5b0c6a3e-8f7e-4c1a-9a51-0d6c1f2e3a4b",
  repeat: "fixed_date",
  intervalMonths: 12,
  intervalMiles: null,
  lastDoneDate: null,
  lastDoneMileage: null,
  dueDate: "2026-12-01",
  dueMileage: null,
};

/** An oil change last done on 2026-06-01 at 40,000 miles, so due on 2026-12-01 or at 45,000 miles. */
const oilChange: RemindedMaintenanceItem = {
  id: "0d6c1f2e-3a4b-4c1a-9a51-5b0c6a3e8f7e",
  repeat: "from_completion",
  intervalMonths: 6,
  intervalMiles: 5_000,
  lastDoneDate: "2026-06-01",
  lastDoneMileage: 40_000,
  dueDate: null,
  dueMileage: null,
};

const window = { days: 30, miles: 500 };

// Now is 2026-10-20 06:00 in Denver (12:00 UTC).
const denver = {
  now: new Date("2026-10-20T12:00:00Z"),
  timeZone: "America/Denver",
  sendTime: "08:00",
  window,
  mileage: null,
};

describe("maintenanceReminderSends", () => {
  it("sends Due Soon at the send time on the day the window opens, and Overdue the day after it falls due", () => {
    expect(maintenanceReminderSends(registration, denver)).toEqual([
      // 08:00 in Denver is 15:00 UTC on both: the clocks went back at 02:00 on 2026-11-01.
      {
        kind: "due_soon",
        deliveryKey: "maintenance:5b0c6a3e-8f7e-4c1a-9a51-0d6c1f2e3a4b:2026-12-01:-:due_soon",
        sendAt: new Date("2026-11-01T15:00:00Z"),
      },
      {
        kind: "overdue",
        deliveryKey: "maintenance:5b0c6a3e-8f7e-4c1a-9a51-0d6c1f2e3a4b:2026-12-01:-:overdue",
        sendAt: new Date("2026-12-02T15:00:00Z"),
      },
    ]);
  });

  it("goes by the user's time zone and send time", () => {
    const sends = maintenanceReminderSends(registration, { ...denver, timeZone: "Europe/London", sendTime: "18:30" });

    expect(sends.map((send) => send.sendAt)).toEqual([
      new Date("2026-11-01T18:30:00Z"),
      new Date("2026-12-02T18:30:00Z"),
    ]);
  });

  it("opens the window the user's number of days before", () => {
    const [dueSoon] = maintenanceReminderSends(registration, { ...denver, window: { ...window, days: 7 } });

    expect(dueSoon!.sendAt).toEqual(new Date("2026-11-24T15:00:00Z"));
  });

  it("sends now what's already due by the date, leaving out Due Soon once it's Overdue", () => {
    expect(maintenanceReminderSends(registration, { ...denver, now: new Date("2026-11-15T12:00:00Z") })).toMatchObject([
      { kind: "due_soon", sendAt: new Date("2026-11-15T12:00:00Z") },
      { kind: "overdue", sendAt: new Date("2026-12-02T15:00:00Z") },
    ]);
    expect(maintenanceReminderSends(registration, { ...denver, now: new Date("2026-12-05T12:00:00Z") })).toEqual([
      expect.objectContaining({ kind: "overdue", sendAt: new Date("2026-12-05T12:00:00Z") }),
    ]);
  });

  it("goes by mileage only when given one, sending now what it's reached", () => {
    const at = (mileage: number) => maintenanceReminderSends(oilChange, { ...denver, mileage });

    expect(at(44_600)).toMatchObject([
      { kind: "due_soon", sendAt: denver.now },
      { kind: "overdue", sendAt: new Date("2026-12-02T15:00:00Z") },
    ]);
    expect(at(45_001)).toMatchObject([{ kind: "overdue", sendAt: denver.now }]);
    expect(at(44_000)).toMatchObject([
      { kind: "due_soon", sendAt: new Date("2026-11-01T15:00:00Z") },
      { kind: "overdue", sendAt: new Date("2026-12-02T15:00:00Z") },
    ]);
    // Without a reading just entered, a mileage past due counts for nothing.
    expect(maintenanceReminderSends(oilChange, denver)).toMatchObject([
      { kind: "due_soon", sendAt: new Date("2026-11-01T15:00:00Z") },
      { kind: "overdue", sendAt: new Date("2026-12-02T15:00:00Z") },
    ]);
  });

  it("keys each send by the item and its due point, so completing it keys the next cycle's anew", () => {
    const [before] = maintenanceReminderSends(oilChange, denver);
    const [after] = maintenanceReminderSends(
      { ...oilChange, lastDoneDate: "2026-10-19", lastDoneMileage: 44_100 },
      denver,
    );

    expect(before!.deliveryKey).toBe("maintenance:0d6c1f2e-3a4b-4c1a-9a51-5b0c6a3e8f7e:2026-12-01:45000:due_soon");
    expect(after!.deliveryKey).toBe("maintenance:0d6c1f2e-3a4b-4c1a-9a51-5b0c6a3e8f7e:2027-04-19:49100:due_soon");
  });

  it("is none for an item with no due point, or a one-time item that's done", () => {
    expect(maintenanceReminderSends({ ...oilChange, lastDoneDate: null, lastDoneMileage: null }, denver)).toEqual([]);
    const recall = { ...registration, repeat: "one_time" as const, intervalMonths: null, lastDoneDate: "2026-10-01" };
    expect(maintenanceReminderSends(recall, denver)).toEqual([]);
  });

  it("sends a mileage-only item's Reminders only on a reading", () => {
    const rotation = { ...oilChange, intervalMonths: null };

    expect(maintenanceReminderSends(rotation, denver)).toEqual([]);
    expect(maintenanceReminderSends(rotation, { ...denver, mileage: 44_600 })).toEqual([
      {
        kind: "due_soon",
        deliveryKey: "maintenance:0d6c1f2e-3a4b-4c1a-9a51-5b0c6a3e8f7e:-:45000:due_soon",
        sendAt: denver.now,
      },
    ]);
  });
});

describe("maintenanceReminder", () => {
  it("names the item, its Vehicle, what it's become and when it's due", () => {
    const due = { date: "2026-12-01", mileage: 45_000, overridden: false };

    expect(maintenanceReminder({ name: "Oil change", vehicleName: "Blue Civic", kind: "due_soon", next: due })).toEqual(
      {
        title: "Oil change is due soon",
        body: "Blue Civic: due Dec 1, 2026 or at 45,000 mi",
      },
    );
    expect(
      maintenanceReminder({
        name: "Registration",
        vehicleName: "Blue Civic",
        kind: "overdue",
        next: { ...due, mileage: null },
      }),
    ).toEqual({ title: "Registration is overdue", body: "Blue Civic: was due Dec 1, 2026" });
    expect(
      maintenanceReminder({
        name: "Tire rotation",
        vehicleName: "Work truck",
        kind: "overdue",
        next: { ...due, date: null },
      }),
    ).toEqual({ title: "Tire rotation is overdue", body: "Work truck: was due at 45,000 mi" });
  });
});

import { describe, expect, it } from "vitest";
import { appointmentWhen, linkFromValue, linkValue, scheduledAppointment } from "./appointment-text";

describe("appointmentWhen", () => {
  const dentist = { date: "2026-10-28", time: "09:30", timeZone: "America/Denver" };

  it("is the time as entered, whatever zone the browser is in", () => {
    expect(appointmentWhen(dentist, "America/Denver")).toBe("Wed, Oct 28, 2026, 9:30 AM");
  });

  it("names the Appointment's time zone when the user's is now another", () => {
    expect(appointmentWhen(dentist, "America/New_York")).toBe("Wed, Oct 28, 2026, 9:30 AM (America/Denver)");
  });
});

describe("the For choice", () => {
  const vehicleId = "0b5f3a52-7d1c-4c0e-9a51-0d6c1f2e3a4b";
  const maintenanceItemId = "5b0c6a3e-8f7e-4c1a-9a51-0d6c1f2e3a4b";

  it("names nothing, a Vehicle, or an item with its Vehicle, and back", () => {
    for (const link of [
      { vehicleId: null, maintenanceItemId: null },
      { vehicleId, maintenanceItemId: null },
      { vehicleId, maintenanceItemId },
    ]) {
      expect(linkFromValue(linkValue(link))).toEqual(link);
    }
    expect(linkValue({ vehicleId, maintenanceItemId })).toBe(`item:${vehicleId}:${maintenanceItemId}`);
  });
});

describe("scheduledAppointment", () => {
  const today = "2026-10-20";
  const oilChange = { id: "item-1", vehicleId: "civic", name: "Oil change", nextDue: { date: "2026-12-01", mileage: null, overridden: false } };

  it("is for the Maintenance Item and its Vehicle, titled for it, on the day it's next due", () => {
    expect(scheduledAppointment(oilChange, today)).toEqual({
      title: "Oil change",
      date: "2026-12-01",
      link: "item:civic:item-1",
    });
  });

  it("is today when the item is overdue or has no due date", () => {
    expect(scheduledAppointment({ ...oilChange, nextDue: { date: "2026-09-01", mileage: null, overridden: false } }, today))
      .toMatchObject({ date: today });
    expect(scheduledAppointment({ ...oilChange, nextDue: { date: null, mileage: 46_200, overridden: false } }, today))
      .toMatchObject({ date: today });
    expect(scheduledAppointment({ ...oilChange, nextDue: null }, today)).toMatchObject({ date: today });
  });
});

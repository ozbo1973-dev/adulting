import { describe, expect, it } from "vitest";
import {
  calendarFromValue,
  calendarLabel,
  calendarOptions,
  calendarValue,
  linkFromValue,
  linkValue,
  reconnectMessage,
  scheduledAppointment,
} from "./appointment-text";

describe("a Calendar Event's text", () => {
  const onCalendar = { accountId: "a1", calendarId: "c1", status: "reconnect" as const };
  const options = {
    options: [{ value: calendarValue({ accountId: "a1", calendarId: "c1" }), label: "Work" }],
    defaultValue: "",
  };

  it("names the viewer's own calendar and tells them to reconnect it", () => {
    const own = { ...onCalendar, owner: { name: "Avery", isCaller: true } };

    expect(calendarLabel(options, own)).toBe("Work");
    expect(reconnectMessage(own, "Work")).toBe("Reconnect this calendar's account to update Work.");
  });

  it("says whose someone else's calendar is and who has to reconnect it", () => {
    const others = { ...onCalendar, owner: { name: "Avery", isCaller: false } };

    expect(calendarLabel(options, others)).toBe("Avery's calendar");
    expect(reconnectMessage(others, "Avery's calendar")).toBe(
      "Avery needs to reconnect their calendar's account to update it.",
    );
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
  const oilChange = {
    id: "item-1",
    vehicleId: "civic",
    name: "Oil change",
    nextDue: { date: "2026-12-01", mileage: null, overridden: false },
  };

  it("is for the Maintenance Item and its Vehicle, titled for it, on the day it's next due", () => {
    expect(scheduledAppointment(oilChange, today)).toEqual({
      title: "Oil change",
      date: "2026-12-01",
      link: "item:civic:item-1",
    });
  });

  it("is today when the item is overdue or has no due date", () => {
    expect(
      scheduledAppointment({ ...oilChange, nextDue: { date: "2026-09-01", mileage: null, overridden: false } }, today),
    ).toMatchObject({ date: today });
    expect(
      scheduledAppointment({ ...oilChange, nextDue: { date: null, mileage: 46_200, overridden: false } }, today),
    ).toMatchObject({ date: today });
    expect(scheduledAppointment({ ...oilChange, nextDue: null }, today)).toMatchObject({ date: today });
  });
});

describe("the calendar choice", () => {
  const personal = { id: "avery@gmail.com", name: "Avery", primary: true };
  const work = { id: "work@group.calendar.google.com", name: "Work", primary: false };
  const avery = {
    accountId: "account-1",
    provider: "google" as const,
    email: "avery@gmail.com",
    missingScopes: [],
    calendars: [personal, work],
  };

  it("names a calendar on an account, and back, whatever its id holds", () => {
    const choice = { accountId: "account-1", calendarId: 'odd"id,with:colons' };

    expect(calendarFromValue(calendarValue(choice))).toEqual(choice);
  });

  it("offers each calendar Google listed, starting on the default one", () => {
    const options = calendarOptions({
      accounts: [avery],
      defaultCalendar: { accountId: "account-1", calendarId: work.id },
    });

    expect(options.options.map(({ label }) => label)).toEqual(["Avery", "Work"]);
    expect(calendarFromValue(options.defaultValue)).toEqual({ accountId: "account-1", calendarId: work.id });
  });

  it("starts on the first calendar with no default, and names the account when there are several", () => {
    const other = {
      accountId: "account-2",
      provider: "google" as const,
      email: "sam@gmail.com",
      missingScopes: [],
      calendars: [work],
    };
    const unreachable = {
      accountId: "account-3",
      provider: "google" as const,
      email: "lee@gmail.com",
      missingScopes: [],
      calendars: null,
    };

    const options = calendarOptions({ accounts: [avery, other, unreachable], defaultCalendar: null });

    expect(options.options.map(({ label }) => label)).toEqual([
      "Avery (avery@gmail.com)",
      "Work (avery@gmail.com)",
      "Work (sam@gmail.com)",
    ]);
    expect(calendarFromValue(options.defaultValue)).toEqual({ accountId: "account-1", calendarId: personal.id });
  });

  it("offers Google and Outlook calendars side by side, naming an account without an email by its provider", () => {
    const outlook = { id: "AAMkADcal1/Q=", name: "Calendar", primary: true };
    const microsoft = {
      accountId: "account-2",
      provider: "microsoft" as const,
      email: null,
      missingScopes: [],
      calendars: [outlook],
    };

    const options = calendarOptions({
      accounts: [avery, microsoft],
      defaultCalendar: { accountId: "account-2", calendarId: outlook.id },
    });

    expect(options.options.map(({ label }) => label)).toEqual([
      "Avery (avery@gmail.com)",
      "Work (avery@gmail.com)",
      "Calendar (Microsoft account)",
    ]);
    expect(calendarFromValue(options.defaultValue)).toEqual({ accountId: "account-2", calendarId: outlook.id });
  });

  it("offers nothing when no calendar can be listed", () => {
    expect(calendarOptions({ accounts: [], defaultCalendar: null })).toEqual({ options: [], defaultValue: "" });
  });
});

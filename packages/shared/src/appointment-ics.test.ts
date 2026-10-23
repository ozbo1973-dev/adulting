import { describe, expect, it } from "vitest";
import { appointmentIcs, appointmentWhen, instantIn, type IcsAppointment } from "./appointment-ics";

const oilChange: IcsAppointment = {
  id: "5b0c6a3e-8f7e-4c1a-9a51-0d6c1f2e3a4b",
  title: "Oil change",
  date: "2026-10-28",
  time: "09:30",
  timeZone: "America/Denver",
  location: "Main St Auto",
  notes: "Ask about the wipers",
  cancelled: false,
  linkedTo: "Blue Civic: Oil change",
};

const downloadedAt = new Date("2026-10-21T18:04:05Z");

/** The lines of an `.ics` file, which ends every line with CRLF. */
function linesOf(ics: string) {
  expect(ics.endsWith("\r\n")).toBe(true);
  return ics.slice(0, -2).split("\r\n");
}

describe("appointmentIcs", () => {
  it("is one event at the Appointment's instant in UTC, an hour long, which any calendar places in its own zone", () => {
    expect(linesOf(appointmentIcs(oilChange, downloadedAt))).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Adulting//Appointments//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      "UID:5b0c6a3e-8f7e-4c1a-9a51-0d6c1f2e3a4b@adulting",
      "DTSTAMP:20261021T180405Z",
      "DTSTART:20261028T153000Z",
      "DTEND:20261028T163000Z",
      "SUMMARY:Oil change",
      "LOCATION:Main St Auto",
      "DESCRIPTION:For Blue Civic: Oil change\\n\\nAsk about the wipers",
      "STATUS:CONFIRMED",
      "END:VEVENT",
      "END:VCALENDAR",
    ]);
  });

  it("escapes text, and leaves out a location and description the Appointment hasn't got", () => {
    const lines = linesOf(
      appointmentIcs(
        { ...oilChange, title: "Dentist; cleaning, x-rays \\ check", location: null, notes: null, linkedTo: null },
        downloadedAt,
      ),
    );

    expect(lines).toContain("SUMMARY:Dentist\\; cleaning\\, x-rays \\\\ check");
    expect(lines.some((line) => line.startsWith("LOCATION") || line.startsWith("DESCRIPTION"))).toBe(false);
  });

  it("marks a cancelled Appointment's event cancelled", () => {
    expect(linesOf(appointmentIcs({ ...oilChange, cancelled: true }, downloadedAt))).toContain("STATUS:CANCELLED");
  });

  it("folds lines longer than 75 octets without splitting a character", () => {
    const notes = `${"Bring the spare key. ".repeat(6)}Café ☕ after.`;
    const lines = linesOf(appointmentIcs({ ...oilChange, notes, linkedTo: null }, downloadedAt));
    const start = lines.findIndex((line) => line.startsWith("DESCRIPTION:"));
    const end = lines.findIndex((line, index) => index > start && !line.startsWith(" "));
    const folded = lines.slice(start, end);

    expect(folded.length).toBeGreaterThan(1);
    expect(folded.every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true);
    // Unfolding (each CRLF and the space after it removed) gives back the whole line.
    expect(folded.map((line, index) => (index === 0 ? line : line.slice(1))).join("")).toBe(`DESCRIPTION:${notes}`);
  });
});

describe("instantIn", () => {
  it("is the instant a wall-clock date and time names in the time zone", () => {
    // Denver is UTC-6 in summer time and UTC-7 in winter.
    expect(instantIn("America/Denver", "2026-10-28", "09:30").toISOString()).toBe("2026-10-28T15:30:00.000Z");
    expect(instantIn("America/Denver", "2026-12-01", "09:30").toISOString()).toBe("2026-12-01T16:30:00.000Z");
    expect(instantIn("UTC", "2026-12-01", "00:00").toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(instantIn("Asia/Kolkata", "2026-12-01", "00:00").toISOString()).toBe("2026-11-30T18:30:00.000Z");
  });

  it("moves a time the clocks skip forward by the gap, as calendars do", () => {
    // Denver's clocks went from 02:00 to 03:00 on 2026-03-08, so 02:30 is 03:30 MDT.
    expect(instantIn("America/Denver", "2026-03-08", "02:30").toISOString()).toBe("2026-03-08T09:30:00.000Z");
  });

  it("takes the first of a time the clocks go through twice", () => {
    // Denver's clocks went from 02:00 back to 01:00 on 2026-11-01; the first 01:30 is MDT.
    expect(instantIn("America/Denver", "2026-11-01", "01:30").toISOString()).toBe("2026-11-01T07:30:00.000Z");
    expect(instantIn("America/Denver", "2026-11-01", "02:30").toISOString()).toBe("2026-11-01T09:30:00.000Z");
  });
});

describe("appointmentWhen", () => {
  const dentist = { date: "2026-10-28", time: "09:30", timeZone: "America/Denver" };

  it("is the time as entered, whatever zone the browser is in", () => {
    expect(appointmentWhen(dentist, "America/Denver")).toBe("Wed, Oct 28, 2026, 9:30 AM");
  });

  it("names the Appointment's time zone when the user's is now another", () => {
    expect(appointmentWhen(dentist, "America/New_York")).toBe("Wed, Oct 28, 2026, 9:30 AM (America/Denver)");
  });
});

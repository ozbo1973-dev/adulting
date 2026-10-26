// An Appointment's time: a wall-clock date and time in a time zone, and the instant that names.

const MINUTE = 60_000;

/** How far the wall clock in `timeZone` is ahead of UTC at `instant`, in milliseconds. */
function offsetAt(timeZone: string, instant: number) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  const wall = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"));
  return wall - Math.floor(instant / MINUTE) * MINUTE;
}

const DAY = 24 * 60 * MINUTE;

/**
 * The instant the wall-clock `date` ("YYYY-MM-DD") and `time` ("HH:MM") name in `timeZone`. Around a clock
 * change it goes as calendar apps do: a time the clocks go through twice is the first, and one they skip is
 * moved on by the gap (02:30 on a spring-forward night is 03:30).
 */
export function instantIn(timeZone: string, date: string, time: string): Date {
  const wall = Date.parse(`${date}T${time}:00Z`);
  // The offsets a day either side; a time zone's offset changes at most once in between.
  const before = wall - offsetAt(timeZone, wall - DAY);
  const after = wall - offsetAt(timeZone, wall + DAY);
  const names = (instant: number) => instant + offsetAt(timeZone, instant) === wall;
  const candidates = [before, after].filter(names);
  // None names it in a gap: the offset before the change carries it past the gap.
  return new Date(candidates.length === 0 ? before : Math.min(...candidates));
}

const whenFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/**
 * When an Appointment is, on the wall clock it was made in, e.g. "Wed, Oct 28, 2026, 9:30 AM". Its time zone
 * is named when it isn't `userTimeZone`, the user's now.
 */
export function appointmentWhen(appointment: { date: string; time: string; timeZone: string }, userTimeZone: string | null) {
  // The wall-clock time as if in UTC, formatted in UTC, so no time zone moves it.
  const when = whenFormat.format(new Date(`${appointment.date}T${appointment.time}:00Z`));
  return appointment.timeZone === (userTimeZone ?? "UTC") ? when : `${when} (${appointment.timeZone})`;
}

/** What an Appointment is for, e.g. "Blue Civic: Oil change"; null when it isn't linked to anything. */
export function appointmentLinkLabel(links: { vehicle: { name: string } | null; maintenanceItem: { name: string } | null }) {
  const { vehicle, maintenanceItem } = links;
  if (vehicle === null) return null;
  return maintenanceItem === null ? vehicle.name : `${vehicle.name}: ${maintenanceItem.name}`;
}

/** What an Appointment's `.ics` file says. */
export type IcsAppointment = {
  id: string;
  title: string;
  /** "YYYY-MM-DD" and "HH:MM", on the wall clock in `timeZone`. */
  date: string;
  time: string;
  timeZone: string;
  location: string | null;
  notes: string | null;
  cancelled: boolean;
  /** What it's for, e.g. "Blue Civic: Oil change"; null when it isn't linked to anything. */
  linkedTo: string | null;
};

/** How long an Appointment's calendar event lasts: Appointments have a start time only. */
const EVENT_LENGTH = 60 * MINUTE;

/** When an Appointment's calendar event ends, given when it starts. */
export function appointmentEventEnd(start: Date) {
  return new Date(start.getTime() + EVENT_LENGTH);
}

/** What an Appointment's calendar event says about it: what it's for, then its notes; "" for neither. */
export function appointmentEventDescription(appointment: { linkedTo: string | null; notes: string | null }) {
  return [appointment.linkedTo === null ? null : `For ${appointment.linkedTo}`, appointment.notes]
    .filter((part) => part !== null)
    .join("\n\n");
}

/** An instant as iCalendar's UTC date-time, e.g. "20261028T153000Z". */
function utcDateTime(instant: Date) {
  return instant.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/**
 * An Appointment as an iCalendar (RFC 5545) file: one event, timed in UTC so Google Calendar and Outlook each
 * show it at the right time in the user's own zone, without the time zone definitions Outlook would otherwise
 * need. It's a one-off copy: later edits don't reach it. `now` is when it's made.
 */
export function appointmentIcs(appointment: IcsAppointment, now: Date): string {
  const start = instantIn(appointment.timeZone, appointment.date, appointment.time);
  const description = appointmentEventDescription(appointment);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Adulting//Appointments//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${appointment.id}@adulting`,
    `DTSTAMP:${utcDateTime(now)}`,
    `DTSTART:${utcDateTime(start)}`,
    `DTEND:${utcDateTime(appointmentEventEnd(start))}`,
    `SUMMARY:${escapeText(appointment.title)}`,
    ...(appointment.location === null ? [] : [`LOCATION:${escapeText(appointment.location)}`]),
    ...(description === "" ? [] : [`DESCRIPTION:${escapeText(description)}`]),
    `STATUS:${appointment.cancelled ? "CANCELLED" : "CONFIRMED"}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map((line) => `${fold(line)}\r\n`).join("");
}

/** The most octets on one line of an iCalendar file, line break aside. */
const LINE_OCTETS = 75;

const utf8 = new TextEncoder();

/** `line` split over lines of at most LINE_OCTETS octets, each after the first starting with a space. */
function fold(line: string) {
  const parts: string[] = [];
  let part = "";
  for (const char of line) {
    // A continuation line's leading space counts toward its octets.
    const room = LINE_OCTETS - (parts.length === 0 ? 0 : 1);
    if (utf8.encode(part + char).length > room) {
      parts.push(part);
      part = "";
    }
    part += char;
  }
  parts.push(part);
  return parts.join("\r\n ");
}

/** Text as an iCalendar TEXT value: backslashes, semicolons, commas and line breaks escaped. */
function escapeText(text: string) {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

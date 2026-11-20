// Instants (a `Date`), such as when Support Access ends, name a moment rather than a day.

/** Cached per time zone: building a format is slow. */
const formats = new Map<string, Intl.DateTimeFormat>();

/**
 * An instant for people, in `timeZone` (UTC without one) and naming it, e.g. "Nov 16, 2026, 2:30 AM MST". The fields
 * are spelled out: `dateStyle`/`timeStyle` can't be combined with `timeZoneName`.
 */
export function formatInstantIn(at: Date, timeZone: string | null) {
  const zone = timeZone ?? "UTC";
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
      timeZone: zone,
    });
    formats.set(zone, format);
  }
  return format.format(at);
}

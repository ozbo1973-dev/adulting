/** The browser's IANA time zone, e.g. "America/Denver". */
export function browserTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

import type { CalendarScope } from "@adulting/validation";
import type { Auth } from "./auth";

export type OwnedCalendar = { id: string; name: string; primary: boolean };

/** How one provider's calendars are connected and listed. */
export type CalendarAccess = {
  /** Shown in the error when its calendars are asked for while switched off, e.g. "Google Calendar". */
  name: string;
  /** That error's code, e.g. "GOOGLE_CALENDAR_DISABLED". */
  disabledCode: string;
  /** Authorization URL parameters "Connect calendar" adds to the provider's sign-in ones. */
  authorizationParams: Record<string, string>;
  /** The calendar scopes the account wasn't granted, from its stored (comma-joined) scopes. */
  missingScopes(stored: string | null): CalendarScope[];
  /** Whether the account was connected for calendars: granted calendar access beyond what sign-in gives. */
  connected(stored: string | null): boolean;
  /** The calendars the account owns, the default first; null when the provider won't answer for it. */
  ownedCalendars(auth: Auth, userId: string, account: { id: string; email: string | null }): Promise<OwnedCalendar[] | null>;
};

/** Owned calendars in the order they're offered: the default first, then by name; the id settles ties. */
export function inOfferOrder(calendars: OwnedCalendar[]) {
  return calendars.sort(
    (a, b) => Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
}

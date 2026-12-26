import type { AppDeps } from "../app";
import { calendarSwitchesOf, enabledCalendarProviders } from "../calendar-connections";
import type { CalendarProviders } from "../calendar-sync";
import { googleCalendarProvider } from "../google-calendar";
import { outlookCalendarProvider } from "../outlook-calendar";

const providerOf = { google: googleCalendarProvider, microsoft: outlookCalendarProvider };

export function calendarProvidersOf(deps: AppDeps): CalendarProviders | undefined {
  const enabled = enabledCalendarProviders(calendarSwitchesOf(deps));
  if (enabled.length === 0) return undefined;
  return Object.fromEntries(enabled.map((provider) => [provider, providerOf[provider](deps.getAuth())]));
}

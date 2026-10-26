import { schema, type Database } from "@adulting/database";
import { CALENDAR_SCOPES, type CalendarProviderId, type CalendarScope, type DefaultCalendar } from "@adulting/validation";
import { APIError } from "better-auth/api";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Auth } from "./auth";
import type { CalendarAccess, OwnedCalendar } from "./calendar-access";
import { googleCalendarAccess } from "./google-calendar";
import { emailFromIdToken } from "./id-token";
import { outlookCalendarAccess } from "./outlook-calendar";

// Connecting calendars, on whichever provider: which accounts are connected for them, their owned calendars, and
// the user's default calendar.

/** Which providers' calendars are switched on. Off, a provider's calendar scopes are refused and its accounts ignored. */
export type CalendarSwitches = { googleCalendarEnabled: boolean; outlookCalendarEnabled: boolean };

const calendarAccess: Record<CalendarProviderId, CalendarAccess> = {
  google: googleCalendarAccess,
  microsoft: outlookCalendarAccess,
};

const isCalendarProvider = (providerId: string): providerId is CalendarProviderId => Object.hasOwn(calendarAccess, providerId);

/** The providers whose calendars are switched on. */
export function enabledCalendarProviders({ googleCalendarEnabled, outlookCalendarEnabled }: CalendarSwitches) {
  return [...(googleCalendarEnabled ? ["google" as const] : []), ...(outlookCalendarEnabled ? ["microsoft" as const] : [])];
}

/** The calendar switches in the app's dependencies; each is off unless given. */
export function calendarSwitchesOf(deps: { isGoogleCalendarEnabled?: () => boolean; isOutlookCalendarEnabled?: () => boolean }) {
  return {
    googleCalendarEnabled: deps.isGoogleCalendarEnabled?.() ?? false,
    outlookCalendarEnabled: deps.isOutlookCalendarEnabled?.() ?? false,
  };
}

/**
 * Whether a Connected Account is used for calendars: granted every calendar scope on a provider whose calendars are
 * switched on.
 */
export function usedForCalendars(account: { providerId: string; scope: string | null }, switches: CalendarSwitches) {
  const { providerId, scope } = account;
  return (
    isCalendarProvider(providerId) &&
    enabledCalendarProviders(switches).includes(providerId) &&
    calendarAccess[providerId].connected(scope) &&
    calendarAccess[providerId].missingScopes(scope).length === 0
  );
}

type LinkSocialBody = { provider: string; scopes?: string[]; additionalParams?: Record<string, string> };

/**
 * Checks a `link-social` request's extra scopes before Better Auth sends the user to the provider. Only a provider's
 * own calendar scopes may be asked for, and only while its calendars are switched on; such a request gets the
 * provider's calendar authorization parameters. Returns the body to use, or undefined to leave a plain sign-in link
 * untouched.
 */
export function checkCalendarLinkRequest<T extends LinkSocialBody>(body: T, switches: CalendarSwitches): T | undefined {
  if (!body.scopes?.length) return undefined;
  const { provider } = body;
  const allowed: readonly string[] = isCalendarProvider(provider) ? CALENDAR_SCOPES[provider] : [];
  if (!isCalendarProvider(provider) || !body.scopes.every((scope) => allowed.includes(scope))) {
    throw new APIError("BAD_REQUEST", {
      code: "SCOPES_NOT_ALLOWED",
      message: "Only a calendar provider's own calendar scopes can be requested.",
    });
  }
  const access = calendarAccess[provider];
  if (!enabledCalendarProviders(switches).includes(provider)) {
    throw new APIError("FORBIDDEN", { code: access.disabledCode, message: `${access.name} isn't available yet.` });
  }
  return { ...body, additionalParams: { ...body.additionalParams, ...access.authorizationParams } };
}

export type CalendarConnection = {
  /** The Better Auth account id of the Connected Account. */
  accountId: string;
  provider: CalendarProviderId;
  email: string | null;
  /** Calendar scopes left out at consent; connecting again asks for them. */
  missingScopes: CalendarScope[];
  /** The calendars the account owns, or null when they can't be listed: scopes missing, or the provider refused the tokens. */
  calendars: OwnedCalendar[] | null;
};

export type CalendarConnections = {
  /** Accounts connected for calendars, including ones whose consent left a calendar scope out. */
  accounts: CalendarConnection[];
  defaultCalendar: DefaultCalendar | null;
};

async function calendarProviderAccounts(db: Database, userId: string, switches: CalendarSwitches) {
  const providers = enabledCalendarProviders(switches);
  if (providers.length === 0) return [];
  const accounts = await db
    .select()
    .from(schema.authAccount)
    .where(and(eq(schema.authAccount.userId, userId), inArray(schema.authAccount.providerId, providers)))
    // eslint-disable-next-line no-restricted-syntax -- Better Auth's table has no seq; id breaks ties.
    .orderBy(asc(schema.authAccount.createdAt), asc(schema.authAccount.id));
  return accounts.map((account) => ({ ...account, provider: account.providerId as CalendarProviderId }));
}

/**
 * The user's accounts connected for calendars on providers switched on, each with its owned calendars, and their
 * default calendar.
 */
export async function listCalendarConnections(
  db: Database,
  auth: Auth,
  userId: string,
  switches: CalendarSwitches,
): Promise<CalendarConnections> {
  // Accounts the user has been through "Connect calendar" with, granting calendar access.
  const accounts = (await calendarProviderAccounts(db, userId, switches)).filter((account) =>
    calendarAccess[account.provider].connected(account.scope),
  );
  const [defaultCalendar] = await db
    .select({ accountId: schema.defaultCalendar.accountId, calendarId: schema.defaultCalendar.calendarId })
    .from(schema.defaultCalendar)
    .where(eq(schema.defaultCalendar.userId, userId));

  return {
    accounts: await Promise.all(
      accounts.map(async (account) => {
        const access = calendarAccess[account.provider];
        const missingScopes = access.missingScopes(account.scope);
        const email = await emailFromIdToken(account.idToken, auth.options.secret);
        return {
          accountId: account.id,
          provider: account.provider,
          email,
          missingScopes,
          calendars: missingScopes.length > 0 ? null : await access.ownedCalendars(auth, userId, { id: account.id, email }),
        };
      }),
    ),
    defaultCalendar: defaultCalendar ?? null,
  };
}

/**
 * Makes `choice` the user's default calendar, if it's one they own on one of their accounts connected for calendars.
 * Returns false, saving nothing, when it isn't.
 */
export async function setDefaultCalendar(
  db: Database,
  auth: Auth,
  userId: string,
  choice: DefaultCalendar,
  switches: CalendarSwitches,
): Promise<boolean> {
  const account = (await calendarProviderAccounts(db, userId, switches)).find((candidate) => candidate.id === choice.accountId);
  if (!account || !usedForCalendars(account, switches)) return false;
  const email = await emailFromIdToken(account.idToken, auth.options.secret);
  const calendars = await calendarAccess[account.provider].ownedCalendars(auth, userId, { id: account.id, email });
  if (!calendars?.some((calendar) => calendar.id === choice.calendarId)) return false;

  await db
    .insert(schema.defaultCalendar)
    .values({ userId, ...choice })
    .onConflictDoUpdate({ target: schema.defaultCalendar.userId, set: choice });
  return true;
}

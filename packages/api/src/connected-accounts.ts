import { schema, type Database } from "@adulting/database";
import { asc, eq } from "drizzle-orm";
import type { SocialProvider } from "./auth";
import { usedForCalendars, type CalendarSwitches } from "./calendar-connections";
import { emailFromIdToken } from "./id-token";

/** What a Connected Account is used for. Every one signs in; one connected for calendars also holds them. */
export type ConnectedAccountUse = "sign-in" | "calendar";

export type ConnectedAccount = {
  /** The Better Auth account id, as `unlink-account` takes it. */
  id: string;
  provider: SocialProvider;
  /** The email the provider gave for this account; it may differ from the user's own. */
  email: string | null;
  uses: ConnectedAccountUse[];
  connectedAt: Date;
  /** False when this is the user's only sign-in method. */
  removable: boolean;
};

export type SignInMethods = {
  password: { id: string; removable: boolean } | null;
  connectedAccounts: ConnectedAccount[];
};

/**
 * A user's ways of signing in: their password, if any, and their Connected Accounts. An account granted every
 * calendar scope is labelled for calendars too, while its provider's calendars are switched on.
 */
export async function listSignInMethods(
  db: Database,
  secret: string,
  userId: string,
  calendarSwitches: CalendarSwitches,
): Promise<SignInMethods> {
  const accounts = await db
    .select()
    .from(schema.authAccount)
    .where(eq(schema.authAccount.userId, userId))
    // eslint-disable-next-line no-restricted-syntax -- Better Auth's table has no seq; id breaks ties.
    .orderBy(asc(schema.authAccount.createdAt), asc(schema.authAccount.id));
  const removable = accounts.length > 1;
  const password = accounts.find((account) => account.providerId === "credential");

  return {
    password: password ? { id: password.id, removable } : null,
    connectedAccounts: await Promise.all(
      accounts
        .filter((account) => account.providerId !== "credential")
        .map(async (account) => ({
          id: account.id,
          provider: account.providerId as SocialProvider,
          email: await emailFromIdToken(account.idToken, secret),
          uses: ["sign-in" as const, ...(usedForCalendars(account, calendarSwitches) ? ["calendar" as const] : [])],
          connectedAt: account.createdAt,
          removable,
        })),
    ),
  };
}


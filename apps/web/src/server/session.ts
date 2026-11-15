import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  ADMINISTRATOR_SESSION_COOKIE,
  callerFor,
  endIfSupportAccessOver,
  isAdministrator,
  SUPPORT_ACCESS_RETURN_PATH,
  type AuthSession,
} from "@adulting/api";
import { getAuth } from "./auth";
import { getDb } from "./db";

/** Where an Administrator lands: they have no Household, so no dashboard or other app page. */
export const ADMIN_AREA = "/admin";

/** Where an Administrator without TOTP sets it up: their password alone signed them in, and it's all they can do. */
export const TOTP_SETUP = "/two-factor-setup";

/**
 * Who's signed in, or null. An Administrator's Support Access session whose Support Access is off has ended, even
 * before its row expires, so it's ended here and counts as nobody. A browser whose Support Access session is over
 * while the Administrator's own session waits in its cookies goes back to that, in the admin area.
 */
export async function getSession() {
  // Read headers first: it marks the page dynamic, so auth (and its env) is never touched at build time.
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (session && !(await endIfSupportAccessOver(getDb(), session))) return session;
  if (hasAdministratorSessionWaiting(requestHeaders)) redirect(`/api/auth${SUPPORT_ACCESS_RETURN_PATH}`);
  return null;
}

/** Whether the request carries the cookie the `admin` plugin keeps an Administrator's own session in during Support Access. */
function hasAdministratorSessionWaiting(requestHeaders: Headers) {
  return (requestHeaders.get("cookie") ?? "")
    .split(";")
    .some((pair) => pair.trim().split("=")[0]?.endsWith(`.${ADMINISTRATOR_SESSION_COOKIE}`));
}

/** The name of the user an Administrator is using Adulting as, for the "Viewing as" banner; null in a user's own session. */
export function viewingAs(session: AuthSession) {
  return session.session.impersonatedBy ? session.user.name : null;
}

/**
 * For pages that need a signed-in user, and who they are in their Household: sends everyone else to sign in, and an
 * Administrator to the admin area, before a Caller is resolved (which would give them a Household).
 */
export async function requireSession() {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  if (isAdministrator(session.user)) redirect(ADMIN_AREA);
  return { ...session, caller: await callerFor(getDb(), session.user) };
}

/**
 * For the admin area's pages: sends anyone not signed in to sign in, and a user who isn't an Administrator to the
 * dashboard. An Administrator who hasn't set up TOTP goes to set it up; the setup page itself (`settingUpTotp`) is
 * only for them, so one who has goes to the admin area.
 */
export async function requireAdministrator({ settingUpTotp = false } = {}) {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  if (!isAdministrator(session.user)) redirect("/");
  if (Boolean(session.user.twoFactorEnabled) === settingUpTotp) redirect(settingUpTotp ? ADMIN_AREA : TOTP_SETUP);
  return session;
}

/** For signed-out pages (sign in, sign up): signed-in users go straight to the dashboard, or an Administrator to the admin area. */
export async function redirectIfSignedIn() {
  const session = await getSession();
  if (session) redirect(isAdministrator(session.user) ? ADMIN_AREA : "/");
}

import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { callerFor, isAdministrator } from "@adulting/api";
import { getAuth } from "./auth";
import { getDb } from "./db";

/** Where an Administrator lands: they have no Household, so no dashboard or other app page. */
export const ADMIN_AREA = "/admin";

export async function getSession() {
  // Read headers first: it marks the page dynamic, so auth (and its env) is never touched at build time.
  const requestHeaders = await headers();
  return getAuth().api.getSession({ headers: requestHeaders });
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

/** For the admin area's pages: sends anyone not signed in to sign in, and a user who isn't an Administrator to the dashboard. */
export async function requireAdministrator() {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  if (!isAdministrator(session.user)) redirect("/");
  return session;
}

/** For signed-out pages (sign in, sign up): signed-in users go straight to the dashboard, or an Administrator to the admin area. */
export async function redirectIfSignedIn() {
  const session = await getSession();
  if (session) redirect(isAdministrator(session.user) ? ADMIN_AREA : "/");
}

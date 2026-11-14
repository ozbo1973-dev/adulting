import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { callerFor } from "@adulting/api";
import { getAuth } from "./auth";
import { getDb } from "./db";

export async function getSession() {
  // Read headers first: it marks the page dynamic, so auth (and its env) is never touched at build time.
  const requestHeaders = await headers();
  return getAuth().api.getSession({ headers: requestHeaders });
}

/** For pages that need a signed-in user, and who they are in their Household: sends everyone else to sign in. */
export async function requireSession() {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  return { ...session, caller: await callerFor(getDb(), session.user) };
}

/** For signed-out pages (sign in, sign up): signed-in users go straight to the dashboard. */
export async function redirectIfSignedIn() {
  if (await getSession()) redirect("/");
}

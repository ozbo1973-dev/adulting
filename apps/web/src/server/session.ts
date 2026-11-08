import "server-only";
import { ensureHousehold, type Actor } from "@adulting/api";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "./auth";
import { getDb } from "./db";

export async function getSession() {
  // Read headers first: it marks the page dynamic, so auth (and its env) is never touched at build time.
  const requestHeaders = await headers();
  return getAuth().api.getSession({ headers: requestHeaders });
}

/** For pages that need a signed-in user: sends everyone else to sign in. */
export async function requireSession() {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  return session;
}

/** Who the signed-in user `userId` acts as: themselves, in their Household. */
export async function actorFor(userId: string): Promise<Actor> {
  const household = await ensureHousehold(getDb(), userId);
  return { userId, householdId: household.id };
}

/** For pages that read a Household's records: the signed-in user and who they act as; sends everyone else to sign in. */
export async function requireActor() {
  const { user } = await requireSession();
  return { user, actor: await actorFor(user.id) };
}

/** For signed-out pages (sign in, sign up): signed-in users go straight to the dashboard. */
export async function redirectIfSignedIn() {
  if (await getSession()) redirect("/");
}

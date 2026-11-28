import { expect } from "vitest";
import type { LoggedAction } from "./action-log";
import { createAdministrator, type AdministratorInput } from "./administrators";
import { cookiesFrom, post, type testApp } from "./test-helpers";

type T = Awaited<ReturnType<typeof testApp>>;

export const testAdministrator = { name: "Ada", email: "ada@adulting.example", password: "a long admin password" };

export function signInWithPassword(t: T, { email, password }: { email: string; password: string } = testAdministrator) {
  return post(t.app, "/api/auth/sign-in/email", { email, password });
}

/** Decodes the RFC 4648 base32 an `otpauth://` URI carries its secret in, as an authenticator app does. */
function fromBase32(encoded: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of encoded.replace(/=+$/, "")) bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  const bytes = bits.match(/.{8}/g) ?? [];
  return String.fromCharCode(...bytes.map((byte) => parseInt(byte, 2)));
}

/** The TOTP secret in the `totpURI` shown at setup. */
export function secretIn(totpURI: string) {
  return fromBase32(new URL(totpURI).searchParams.get("secret")!);
}

/** The code the Administrator's authenticator app shows right now. */
export async function totpCode(t: T, secret: string) {
  const { code } = await t.auth.api.generateTOTP({ body: { secret } });
  return code;
}

/**
 * Sets up TOTP as the setup page does, with a signed-in Administrator's `cookie`: asks for a secret with their password,
 * then confirms it with a code. Confirming replaces the session, so the returned `cookie` is the one to use from then on.
 */
export async function setUpTotp(t: T, cookie: string, password = testAdministrator.password) {
  const enabled = await t.request("POST", "/api/auth/two-factor/enable", cookie, { password });
  const { totpURI } = (await enabled.json()) as { totpURI: string };
  const secret = secretIn(totpURI);
  const verified = await t.request("POST", "/api/auth/two-factor/verify-totp", cookie, { code: await totpCode(t, secret) });
  return { status: verified.status, secret, cookie: cookiesFrom(verified) };
}

/**
 * Creates an Administrator as the developer script does, and signs them in through TOTP setup, so they can use the
 * admin area. Uses a `/two-factor/verify-totp` request, of the three per 10 seconds Better Auth allows.
 */
export async function signInAsAdministrator(t: T, administrator: AdministratorInput = testAdministrator) {
  const user = await createAdministrator(t.auth, administrator);
  const signedIn = await signInWithPassword(t, administrator);
  const { cookie, secret } = await setUpTotp(t, cookiesFrom(signedIn), administrator.password);
  return { id: user.id, email: user.email, cookie, secret };
}

/** The Action log, newest first, as the Administrator signed in with `cookie` reads it in the admin area. */
export async function loggedActions(t: T, cookie: string) {
  const res = await t.request("GET", "/api/v1/admin/actions", cookie);
  expect(res.status).toBe(200);
  return ((await res.json()) as { actions: LoggedAction[] }).actions;
}

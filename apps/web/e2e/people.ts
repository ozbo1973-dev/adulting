import { expect, type Browser, type Page } from "@playwright/test";
import { actUntil, TRY_TIMEOUT } from "./retry";
import { clearRateLimits, createTestAdministrator, TEST_PASSWORD, totpCode } from "./server";

// Signing in people other than the demo user, each in a browser of their own: throwaway users and Administrators the
// journey creates (server.ts), so the demo user the other specs rely on is left as seeded.

/** The caller closes the page's context. */
export async function signedOutPage(browser: Browser) {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  return context.newPage();
}

export async function signInThroughTheForm(page: Page, email: string, done: () => Promise<void>) {
  await clearRateLimits();
  await page.goto("/sign-in");
  const signIn = page.getByRole("button", { name: "Sign in", exact: true });
  await actUntil(
    page.getByLabel("Password"),
    async () => {
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(TEST_PASSWORD);
      await signIn.click({ timeout: TRY_TIMEOUT });
    },
    done,
  );
}

export async function signInAsUser(browser: Browser, email: string) {
  const page = await signedOutPage(browser);
  // The first sign-in against `next dev` waits for the dashboard to compile.
  await signInThroughTheForm(page, email, () => expect(page).toHaveURL("/", { timeout: 20_000 }));
  return page;
}

/**
 * Sets up TOTP as the setup page does, but through Better Auth's endpoints. The setup key is returned for codes later
 * on.
 */
export async function signInAsAdministrator(browser: Browser, name: string, email: string) {
  await createTestAdministrator(name, email);
  await clearRateLimits();
  const page = await signedOutPage(browser);
  // The context's request shares the browser's cookies, so the session it's given is the page's.
  const auth = (path: string, data: object) =>
    page.request.post(`/api/auth${path}`, { data, headers: { origin: "http://localhost:3000" } });
  expect((await auth("/sign-in/email", { email, password: TEST_PASSWORD })).ok()).toBe(true);
  const enabled = await auth("/two-factor/enable", { password: TEST_PASSWORD });
  expect(enabled.ok()).toBe(true);
  const { totpURI } = (await enabled.json()) as { totpURI: string };
  const setupKey = new URL(totpURI).searchParams.get("secret")!;
  expect((await auth("/two-factor/verify-totp", { code: await totpCode(setupKey) })).ok()).toBe(true);
  await page.goto("/admin");
  await expect(page.getByRole("navigation", { name: "Admin" })).toBeVisible({ timeout: 20_000 });
  return { page, setupKey };
}

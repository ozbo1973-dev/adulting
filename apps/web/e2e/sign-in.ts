import { expect, type Page } from "@playwright/test";

/** Signs in as the seeded demo user (DEMO_USER in packages/api/src/seed/demo-user.ts) and waits for the dashboard. */
export async function signIn(page: Page) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill("demo@adulting.local");
  await page.getByLabel("Password").fill("adulting-demo-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  // The first sign-in against `next dev` waits for the auth route and dashboard to compile.
  await expect(page).toHaveURL("/", { timeout: 30_000 });
}

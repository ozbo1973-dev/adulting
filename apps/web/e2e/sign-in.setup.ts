import { expect, test as setup } from "@playwright/test";
import { DEMO_SESSION } from "./demo-session";

// Signing in once, rather than before each test, keeps the run under Better Auth's sign-in rate limit.
setup("sign in as the demo user", async ({ page }) => {
  // The seeded demo user (DEMO_USER in packages/api/src/seed/demo-user.ts).
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill("demo@adulting.local");
  await page.getByLabel("Password").fill("adulting-demo-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  // The first sign-in against `next dev` waits for the auth route and dashboard to compile.
  await expect(page).toHaveURL("/", { timeout: 30_000 });
  await page.context().storageState({ path: DEMO_SESSION });
});

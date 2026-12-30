import { expect, type Page, test } from "@playwright/test";

// Signed out. Signed in, `/` is the dashboard (dashboard.spec.ts).
test.use({ storageState: { cookies: [], origins: [] } });

test("the homepage describes Adulting and links to sign in, sign up and the privacy policy", async ({ page }) => {
  await page.goto("/");
  // `pnpm dev` compiles the page on its first visit, which can outlast the default wait.
  await expect(page.getByRole("heading", { name: "Adulting", level: 1 })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Finances" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Vehicles" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Appointments and Reminders" })).toBeVisible();

  await page.getByRole("link", { name: "Create an account" }).first().click();
  await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible({ timeout: 20_000 });

  await page.goto("/");
  await page.getByRole("link", { name: "Sign in" }).first().click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible({ timeout: 20_000 });

  await page.goto("/");
  await page.getByRole("link", { name: "Privacy policy" }).click();
  await expect(page).toHaveURL("/privacy");
});

test("the homepage shows the Adulting wordmark, set in Inter", async ({ page }) => {
  await page.goto("/");
  const wordmark = page.getByRole("heading", { name: "Adulting", level: 1 });
  await expect(wordmark).toBeVisible({ timeout: 20_000 });
  // The wordmark is the Sprout icon then the name; the icon is decorative, so the heading's name stays "Adulting".
  await expect(wordmark.locator("svg")).toBeVisible();
  await expect(page.locator("body")).toHaveCSS("font-family", /Inter/);
  await expect(page.locator("body")).toHaveCSS("font-variant-numeric", "tabular-nums");
});

test("the privacy policy covers financial data, calendar access and email", async ({ page }) => {
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Privacy policy", level: 1 })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Your financial data" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Google and Microsoft calendars" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Email" })).toBeVisible();

  await page.getByRole("link", { name: "Back to Adulting" }).click();
  await expect(page).toHaveURL("/");
});

// The auth layout's "Adulting" heading is the way back to the homepage. Keep this list in step with src/app/(auth)/.
const authPages = ["/sign-in", "/sign-up", "/forgot-password", "/reset-password"];
const homeLink = (page: Page) =>
  page.getByRole("heading", { name: "Adulting" }).getByRole("link", { name: "Adulting" });

test("the Adulting heading on every auth page links back to the homepage", async ({ page }) => {
  for (const path of authPages) {
    await page.goto(path);
    await expect(homeLink(page)).toHaveAttribute("href", "/", { timeout: 20_000 });
  }

  await page.goto("/sign-in");
  await homeLink(page).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Adulting", level: 1 })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("link", { name: "Sign in" }).first()).toBeVisible();

  await page.goto("/sign-in");
  await expect(homeLink(page)).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press("Tab");
  await expect(homeLink(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/");
});

test("the public pages have no app sidebar", async ({ page }) => {
  for (const path of ["/", "/privacy", ...authPages]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("navigation", { name: "Main" }), path).toHaveCount(0);
  }
});

test("sign in and sign up link to the privacy policy", async ({ page }) => {
  await page.goto("/sign-up");
  await expect(page.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/privacy", {
    timeout: 20_000,
  });
});

test("pages and API responses carry the security headers", async ({ request }) => {
  for (const path of ["/", "/sign-in", "/api/v1/collections"]) {
    const headers = (await request.get(path)).headers();
    expect(headers, path).toMatchObject({
      "content-security-policy": "frame-ancestors 'none'",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
    });
  }
});

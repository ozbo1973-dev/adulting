import { expect, test, type Page } from "@playwright/test";

// The shell every signed-in page renders in: the sidebar's navigation, its drawer on mobile, and the two content
// widths. Starts signed in as the demo user (see sign-in.setup.ts), whom the seed gives an unread Reminder and a Work truck.

// Each flow visits many pages, which `pnpm dev` compiles on their first visit.
test.slow();

const sidebarNav = (page: Page) => page.getByRole("navigation", { name: "Main" });

/** The page header's width: the content column it spans. */
async function contentWidth(page: Page) {
  const box = await page.getByRole("main").locator("header").first().boundingBox();
  if (!box) throw new Error("The page header isn't on the page");
  return box.width;
}

test("moves between areas with the sidebar, marking the current page, detail pages included", async ({ page }) => {
  await page.goto("/");
  const nav = sidebarNav(page);
  await expect(nav).toBeVisible({ timeout: 20_000 });
  await expect(nav.getByRole("link", { name: "Reminders (1 unread)" })).toBeVisible();

  await nav.getByRole("link", { name: "Transactions" }).click();
  await expect(page).toHaveURL(/\/finance\/transactions$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Transactions", level: 1 })).toBeVisible({ timeout: 20_000 });
  await expect(nav.getByRole("link", { name: "Transactions" })).toHaveAttribute("aria-current", "page");

  // Budget opens a Budget Month, a detail page still under Budget.
  await nav.getByRole("link", { name: "Budget", exact: true }).click();
  await expect(page).toHaveURL(/\/finance\/budget\/\d{4}-\d{2}$/, { timeout: 20_000 });
  await expect(nav.getByRole("link", { name: "Budget", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: "Transactions" })).not.toHaveAttribute("aria-current");

  await nav.getByRole("link", { name: "Vehicles" }).click();
  await expect(page.getByRole("heading", { name: "Vehicles", level: 1 })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("main").getByRole("link", { name: "Work truck" }).first().click();
  await expect(page.getByRole("heading", { name: "Work truck", level: 1 })).toBeVisible({ timeout: 20_000 });
  await expect(nav.getByRole("link", { name: "Vehicles" })).toHaveAttribute("aria-current", "page");

  // Keyboard: a nav link takes focus and Enter follows it.
  await nav.getByRole("link", { name: "Settings" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible({ timeout: 20_000 });
  await expect(nav.getByRole("link", { name: "Settings" })).toHaveAttribute("aria-current", "page");

  // The wordmark goes back to the dashboard.
  await nav.getByRole("link", { name: "Adulting" }).click();
  await expect(page).toHaveURL("/", { timeout: 20_000 });
  await expect(page.getByRole("region", { name: "Finances" })).toBeVisible({ timeout: 20_000 });
});

test("shows Transactions, Budget Months, Year totals and Net worth wide, and other pages narrow", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible({ timeout: 20_000 });
  const narrow = await contentWidth(page);

  for (const path of ["/finance/transactions", "/finance/budget", "/finance/year-totals", "/finance/net-worth"]) {
    await page.goto(path);
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
    expect(await contentWidth(page), path).toBeGreaterThan(narrow);
  }

  for (const path of ["/", "/finance/transfers", "/finance/due-dates", "/vehicles", "/reminders"]) {
    await page.goto(path);
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
    expect(await contentWidth(page), path).toBe(narrow);
  }
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("opens the sidebar as a drawer from the menu button, which closes after navigating", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Finances" })).toBeVisible({ timeout: 20_000 });
    await expect(sidebarNav(page)).toBeHidden();

    // A click before hydration does nothing, so it's retried until the drawer opens.
    const menu = page.getByRole("button", { name: "Toggle sidebar" });
    await expect(async () => {
      await menu.click({ timeout: 2_000 });
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 2_000 });
    }).toPass();

    await page.getByRole("dialog").getByRole("link", { name: "Appointments" }).click();
    await expect(page.getByRole("heading", { name: "Appointments", level: 1 })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("dialog")).toBeHidden();
  });
});

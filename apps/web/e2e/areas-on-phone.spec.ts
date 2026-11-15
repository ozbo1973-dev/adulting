import { expect, test, type Page } from "@playwright/test";
import { openDialog } from "./retry";

// The dashboard, and the Vehicles, Appointments, Reminders and Settings pages on a small phone, as the demo user (see sign-in.setup.ts):
// nothing is wider than the screen, so the page never scrolls sideways; a wide table scrolls inside its card,
// and a dialog fills the screen and scrolls inside.
test.use({ viewport: { width: 375, height: 812 } });

/** How far the page is wider than the screen, in CSS pixels; 0 when nothing overflows. */
async function overflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

async function expectNoOverflow(page: Page, what: string) {
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
  expect(await overflow(page), what).toBe(0);
}

test("the Vehicles, Appointments, Reminders and Settings pages fit a 375px-wide screen", async ({ page }) => {
  for (const path of ["/vehicles", "/appointments", "/reminders", "/settings"]) {
    await page.goto(path);
    await expectNoOverflow(page, path);
  }

  await page.goto("/vehicles");
  await page.getByRole("main").getByRole("link", { name: "Work truck" }).click({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Work truck", level: 1 })).toBeVisible({ timeout: 20_000 });
  await expectNoOverflow(page, "a Vehicle's page");
});

test("the dashboard stacks its cards in one column, in reading order, that fits a 375px-wide screen", async ({
  page,
}) => {
  await page.goto("/");
  await expectNoOverflow(page, "the dashboard");

  // One column: every card starts at the same left edge as the one before, and below it.
  let previous: { x: number; y: number; height: number } | null = null;
  for (const name of [
    "Budget",
    "Net Worth",
    "Investments",
    "Due dates",
    "Vehicles",
    "Upcoming appointments",
    "Unread reminders",
  ]) {
    const box = await page.getByRole("region", { name, exact: true }).boundingBox();
    if (!box) throw new Error(`No ${name} card on the dashboard`);
    if (previous) {
      expect(box.x, name).toBe(previous.x);
      expect(box.y, name).toBeGreaterThanOrEqual(previous.y + previous.height);
    }
    previous = box;
  }

  // The Net Worth line chart fits inside its card.
  const netWorth = page.getByRole("region", { name: "Net Worth", exact: true });
  const card = await netWorth.boundingBox();
  const chart = await netWorth.getByRole("figure").boundingBox();
  if (!card || !chart) throw new Error("No Net Worth line chart on the dashboard");
  expect(chart.x).toBeGreaterThanOrEqual(card.x);
  expect(chart.x + chart.width).toBeLessThanOrEqual(card.x + card.width);
});

test("an Add dialog fills almost the whole 375x812 screen and scrolls inside it", async ({ page }) => {
  await page.goto("/vehicles");
  const dialog = await openDialog(page, page.getByRole("button", { name: "Add a vehicle" }), "Add a vehicle");
  const box = await dialog.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(375 - 32);
  expect(box?.height).toBeGreaterThanOrEqual(812 - 32);
  await expect(dialog).toHaveCSS("overflow-y", "auto");
  expect(await overflow(page), "the page behind the dialog").toBe(0);
});

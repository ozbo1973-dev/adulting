import { expect, test, type Locator, type Page } from "@playwright/test";
import { actUntil, clickUntil, openDialog, TRY_TIMEOUT } from "./retry";

// The shell every signed-in page renders in: the sidebar's navigation, its drawer on mobile, and the two content
// widths. Starts signed in as the demo user (see sign-in.setup.ts), whom the seed gives an unread Reminder and a Work truck.

// Each flow visits many pages, which `pnpm dev` compiles on their first visit.
test.slow();

const sidebarNav = (page: Page) => page.getByRole("navigation", { name: "Main" });
/** The Finance section's page links in order, Setup's included while they show, in `sidebar`: the nav or the drawer. */
const financeLinks = (sidebar: Locator) => sidebar.getByRole("list", { name: "Finance" }).getByRole("link");
const setupButton = (page: Page) => sidebarNav(page).getByRole("button", { name: "Setup", exact: true });

const everydayPages = ["Budget", "Transactions", "Transfers", "Net Worth", "Investments", "Year Totals"];
const setupPages = ["Accounts", "Categories", "Due Dates", "Baseline"];
/** All ten Finance pages in the sidebar's order, as they show with Setup open or in icon mode. */
const financePages = [...everydayPages, ...setupPages];

/**
 * Clicks Setup until it's open, or closed when `open` is false: a click before hydration does nothing, so it's tried
 * again. Once it's in the state asked for it isn't clicked again.
 */
function toggleSetup(page: Page, open: boolean) {
  const setup = setupButton(page);
  // Setup while it's still in the other state, which goes away once a click takes.
  const unchanged = setup.and(page.locator(`[aria-expanded="${String(!open)}"]`));
  return clickUntil(unchanged, () => expect(setup).toHaveAttribute("aria-expanded", String(open), { timeout: TRY_TIMEOUT }));
}

/**
 * Hovers `trigger` and expects the tooltip `text`. The sidebar's tooltips share one provider, and once the pointer
 * leaves an open one's trigger no other opens until a later move lands outside its grace area, toward the right of the
 * trigger; the move that clears it opens nothing. So each try first moves the pointer, in steps, to the viewport's
 * bottom right, clear of the sidebar and of that grace area, checks no tooltip shows, and only then hovers.
 */
async function expectTooltipOnHover(page: Page, trigger: Locator, text: string) {
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("The page has no viewport");
  const tooltip = page.getByRole("tooltip");
  await expect(async () => {
    await page.mouse.move(viewport.width - 1, viewport.height - 1, { steps: 10 });
    await expect(tooltip).toHaveCount(0, { timeout: TRY_TIMEOUT });
    await trigger.hover({ timeout: TRY_TIMEOUT });
    await expect(tooltip).toHaveText(text, { timeout: TRY_TIMEOUT });
  }).toPass();
}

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
  await expect(page.getByRole("region", { name: "Budget" })).toBeVisible({ timeout: 20_000 });
});

test("groups the set-once Finance pages under Setup, which opens and closes by hand, mouse or keyboard", async ({ page }) => {
  await page.goto("/finance/budget");
  const nav = sidebarNav(page);
  await expect(nav).toBeVisible({ timeout: 20_000 });

  // Setup starts closed: only the everyday pages show.
  await expect(financeLinks(nav)).toHaveText(everydayPages);
  const setup = setupButton(page);
  await expect(setup).toHaveAttribute("aria-expanded", "false");
  for (const name of setupPages) await expect(nav.getByRole("link", { name })).toBeHidden();

  await toggleSetup(page, true);
  await expect(financeLinks(nav)).toHaveText(financePages);
  await toggleSetup(page, false);
  await expect(financeLinks(nav)).toHaveText(everydayPages);

  // Keyboard: Setup is the Tab stop after Year Totals, and the links inside it are skipped while it's closed.
  await nav.getByRole("link", { name: "Year Totals" }).focus();
  await page.keyboard.press("Tab");
  await expect(setup).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(nav.getByRole("link", { name: "Vehicles" })).toBeFocused();

  // Enter and Space both toggle it.
  await page.keyboard.press("Shift+Tab");
  await expect(setup).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(setup).toHaveAttribute("aria-expanded", "true");
  for (const name of setupPages) await expect(nav.getByRole("link", { name })).toBeVisible();
  await page.keyboard.press("Space");
  await expect(setup).toHaveAttribute("aria-expanded", "false");
  for (const name of setupPages) await expect(nav.getByRole("link", { name })).toBeHidden();
  await page.keyboard.press("Space");
  await expect(setup).toHaveAttribute("aria-expanded", "true");

  // A Setup page is marked current inside Setup; Setup itself isn't a page.
  await nav.getByRole("link", { name: "Categories" }).click();
  await expect(page.getByRole("heading", { name: "Categories", level: 1 })).toBeVisible({ timeout: 20_000 });
  await expect(setup).toHaveAttribute("aria-expanded", "true");
  await expect(nav.getByRole("link", { name: "Categories" })).toHaveAttribute("aria-current", "page");
  await expect(setup).not.toHaveAttribute("aria-current");
});

test("opens Setup by itself on its pages, detail pages included, and leaves it as it is elsewhere", async ({ page }) => {
  // Landing on a Setup page: Setup is open and the page is current.
  await page.goto("/finance/categories");
  const nav = sidebarNav(page);
  await expect(page.getByRole("heading", { name: "Categories", level: 1 })).toBeVisible({ timeout: 20_000 });
  const setup = setupButton(page);
  await expect(setup).toHaveAttribute("aria-expanded", "true");
  await expect(nav.getByRole("link", { name: "Categories" })).toHaveAttribute("aria-current", "page");

  // Leaving Setup for Budget leaves it open.
  await nav.getByRole("link", { name: "Budget", exact: true }).click();
  await expect(page).toHaveURL(/\/finance\/budget\/\d{4}-\d{2}$/, { timeout: 20_000 });
  await expect(setup).toHaveAttribute("aria-expanded", "true");

  // Closed by hand outside Setup, it opens again on reaching a Setup page from elsewhere: here, a dashboard link.
  await toggleSetup(page, false);
  await nav.getByRole("link", { name: "Adulting" }).click();
  await expect(page).toHaveURL("/", { timeout: 20_000 });
  await expect(setup).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("region", { name: "Due dates" }).getByRole("link", { name: "All due dates" }).click();
  await expect(page).toHaveURL(/\/finance\/due-dates$/, { timeout: 20_000 });
  await expect(setup).toHaveAttribute("aria-expanded", "true");
  await expect(nav.getByRole("link", { name: "Due Dates" })).toHaveAttribute("aria-current", "page");

  // Closed by hand on a Setup page, it stays closed until the next navigation into Setup.
  await toggleSetup(page, false);
  await nav.getByRole("link", { name: "Transactions" }).click();
  await expect(page).toHaveURL(/\/finance\/transactions$/, { timeout: 20_000 });
  await expect(setup).toHaveAttribute("aria-expanded", "false");

  // Into Setup again it opens; closed there and on to one Account's detail page, it opens again and Accounts is current.
  await page.goto("/finance/accounts");
  await expect(setup).toHaveAttribute("aria-expanded", "true", { timeout: 20_000 });
  await toggleSetup(page, false);
  await page.getByRole("main").getByRole("link", { name: "Ally Savings" }).click();
  await expect(page).toHaveURL(/\/finance\/accounts\/[^/]+$/, { timeout: 20_000 });
  await expect(setup).toHaveAttribute("aria-expanded", "true");
  await expect(nav.getByRole("link", { name: "Accounts" })).toHaveAttribute("aria-current", "page");

  // The open state isn't remembered between visits: a fresh load outside Setup starts closed.
  await page.goto("/finance/budget");
  await expect(nav).toBeVisible({ timeout: 20_000 });
  await expect(setup).toHaveAttribute("aria-expanded", "false");
});

test("marks Setup active only while it's closed over the current page, and never as the current page", async ({ page }) => {
  // On a Setup page with Setup open, only the page's sub-item is marked.
  await page.goto("/finance/categories");
  const nav = sidebarNav(page);
  await expect(page.getByRole("heading", { name: "Categories", level: 1 })).toBeVisible({ timeout: 20_000 });
  const setup = setupButton(page);
  const categories = nav.getByRole("link", { name: "Categories" });
  await expect(setup).toHaveAttribute("aria-expanded", "true");
  await expect(categories).toHaveAttribute("data-active", "true");
  await expect(categories).toHaveAttribute("aria-current", "page");
  await expect(setup).toHaveAttribute("data-active", "false");

  // Closed by hand, Setup takes the active style in the page's place, but it isn't a page.
  await toggleSetup(page, false);
  await expect(setup).toHaveAttribute("data-active", "true");
  await expect(setup).not.toHaveAttribute("aria-current");

  // Outside Setup it's never active, closed or open.
  await nav.getByRole("link", { name: "Transactions" }).click();
  await expect(page).toHaveURL(/\/finance\/transactions$/, { timeout: 20_000 });
  await expect(setup).toHaveAttribute("aria-expanded", "false");
  await expect(setup).toHaveAttribute("data-active", "false");
  await toggleSetup(page, true);
  await expect(setup).toHaveAttribute("data-active", "false");
});

test("shows all ten Finance pages as icons with tooltips, and no Setup, once the sidebar is collapsed", async ({ page }) => {
  await page.goto("/finance/budget");
  const nav = sidebarNav(page);
  await expect(nav).toBeVisible({ timeout: 20_000 });
  const setup = setupButton(page);
  await expect(setup).toBeVisible();

  // A click before hydration does nothing, so it's tried again until Setup goes.
  const toggle = page.getByRole("button", { name: "Toggle sidebar", exact: true });
  await actUntil(
    setup,
    () => toggle.click({ timeout: TRY_TIMEOUT }),
    () => expect(setup).toBeHidden({ timeout: TRY_TIMEOUT }),
  );

  await expect(financeLinks(nav)).toHaveText(financePages);
  for (const name of financePages) await expect(nav.getByRole("link", { name })).toBeVisible();

  // Every icon has a tooltip, Setup's pages included.
  for (const name of financePages) await expectTooltipOnHover(page, nav.getByRole("link", { name }), name);
});

test("shows the dashboard, Transactions, Budget Months, Year totals and Net worth wide, and other pages narrow", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible({ timeout: 20_000 });
  const narrow = await contentWidth(page);

  for (const path of ["/", "/finance/transactions", "/finance/budget", "/finance/year-totals", "/finance/net-worth"]) {
    await page.goto(path);
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
    expect(await contentWidth(page), path).toBeGreaterThan(narrow);
  }

  for (const path of ["/finance/transfers", "/finance/due-dates", "/vehicles", "/reminders"]) {
    await page.goto(path);
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
    expect(await contentWidth(page), path).toBe(narrow);
  }
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("opens the sidebar as a drawer from the menu button, which closes after navigating", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Budget" })).toBeVisible({ timeout: 20_000 });
    await expect(sidebarNav(page)).toBeHidden();

    await openDialog(page, page.getByRole("button", { name: "Toggle sidebar" }), "Sidebar");

    await page.getByRole("dialog").getByRole("link", { name: "Appointments" }).click();
    await expect(page.getByRole("heading", { name: "Appointments", level: 1 })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("dialog")).toBeHidden();
  });

  test("keeps the drawer open while Setup opens and closes, and closes it after following a Setup page", async ({ page }) => {
    await page.goto("/finance/budget");
    await expect(page).toHaveURL(/\/finance\/budget\/\d{4}-\d{2}$/, { timeout: 20_000 });

    const drawer = await openDialog(page, page.getByRole("button", { name: "Toggle sidebar" }), "Sidebar");
    const setup = drawer.getByRole("button", { name: "Setup", exact: true });
    await expect(setup).toHaveAttribute("aria-expanded", "false");

    await setup.click();
    await expect(setup).toHaveAttribute("aria-expanded", "true");
    await expect(drawer).toBeVisible();
    for (const name of setupPages) await expect(drawer.getByRole("link", { name })).toBeVisible();

    await setup.click();
    await expect(setup).toHaveAttribute("aria-expanded", "false");
    await expect(drawer).toBeVisible();
    for (const name of setupPages) await expect(drawer.getByRole("link", { name })).toBeHidden();

    await setup.click();
    await drawer.getByRole("link", { name: "Categories" }).click();
    await expect(page.getByRole("heading", { name: "Categories", level: 1 })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("dialog")).toBeHidden();
  });

  test("shows the drawer expanded, with Setup, even when the desktop sidebar is collapsed to icons", async ({ page }) => {
    // The cookie the desktop sidebar's toggle writes when it collapses.
    await page.context().addCookies([{ name: "sidebar_state", value: "false", url: "http://localhost:3000" }]);
    await page.goto("/finance/budget");
    await expect(page).toHaveURL(/\/finance\/budget\/\d{4}-\d{2}$/, { timeout: 20_000 });

    const drawer = await openDialog(page, page.getByRole("button", { name: "Toggle sidebar" }), "Sidebar");
    // Expanded: Setup shows, closed, and the flat icon-mode copies of its pages don't.
    const setup = drawer.getByRole("button", { name: "Setup", exact: true });
    await expect(setup).toBeVisible();
    await expect(financeLinks(drawer)).toHaveText(everydayPages);
    for (const name of setupPages) await expect(drawer.getByRole("link", { name })).toBeHidden();

    await setup.click();
    await expect(financeLinks(drawer)).toHaveText([
      ...everydayPages,
      ...setupPages,
    ]);
  });
});

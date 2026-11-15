import { expect, test, type Page } from "@playwright/test";
import { actUntil, clickUntil, TRY_TIMEOUT } from "./retry";

// The dashboard's actions, each sending its request through Next to the API. Starts signed in as the demo user (see
// sign-in.setup.ts), whom the seed gives an Overdue Water bill, a Due Soon card payment and insurance premium, a Work
// truck with Overdue items and mileage last read 47 days ago, an archived Old Corolla, upcoming and cancelled
// Appointments, and an unread Reminder for an eye exam.
let broken: string[];

test.beforeEach(async ({ page }) => {
  // Accepts the confirmation a delete asks for.
  page.on("dialog", (dialog) => void dialog.accept());
  // A 405 (a method Next doesn't route) or 5xx is a wiring fault, never an answer the UI expects.
  broken = [];
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (pathname.startsWith("/api/") && (response.status() === 405 || response.status() >= 500)) {
      broken.push(`${response.request().method()} ${pathname} → ${response.status()}`);
    }
  });
});

test.afterEach(() => {
  expect(broken, "API requests that failed").toEqual([]);
});

/** Opens the dashboard; `pnpm dev` compiles it on its first visit, which can outlast the default wait. */
async function openDashboard(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Budget" })).toBeVisible({ timeout: 20_000 });
}

/** Where the dashboard card named `name` sits on the page. */
async function boxOf(page: Page, name: string) {
  const box = await page.getByRole("region", { name, exact: true }).boundingBox();
  if (!box) throw new Error(`No ${name} card on the dashboard`);
  return box;
}

test("shows financial highlights, Due Dates and Vehicles needing attention, upcoming Appointments and unread Reminders", async ({
  page,
}) => {
  await openDashboard(page);

  const budget = page.getByRole("region", { name: "Budget" });
  await expect(budget).toContainText(/Saved this month\$[\d,]+\.\d\d|budget isn’t started yet/);
  await expect(budget.getByRole("link", { name: "View budget" })).toBeVisible();
  // The demo's month is started, so the chart shows, read out to screen readers as text.
  await expect(budget.getByRole("img")).toHaveAccessibleName(
    /^Income: \$[\d,]+\.\d\d planned, \$[\d,]+\.\d\d actual\. Expense: \$[\d,]+\.\d\d planned, \$[\d,]+\.\d\d actual\.$/,
  );
  const netWorth = page.getByRole("region", { name: "Net Worth" });
  await expect(netWorth).toContainText(/Estimated net worth\$[\d,]+\.\d\d/);
  await expect(netWorth).toContainText(/[+−]\$[\d,]+\.\d\d since last month/);
  // The line chart's text version: its first and last months and amounts, with the years when it crosses one.
  await expect(netWorth.getByRole("figure")).toHaveAccessibleName(
    /^Net worth, [A-Z][a-z]+( \d{4})?( to [A-Z][a-z]+( \d{4})?)?: -?\$[\d,]+( to -?\$[\d,]+)?$/,
  );
  await expect(netWorth.locator(".recharts-line").first()).toBeVisible();
  await expect(netWorth.getByRole("link", { name: "View net worth" })).toHaveAttribute("href", "/finance/net-worth");
  // The seed's brokerage, 401(k) and life policy, across its Collections.
  const investments = page.getByRole("region", { name: "Investments" });
  await expect(investments).toContainText(/Investments total\$[\d,]+\.\d\d/);
  await expect(investments).toContainText(/[+−]\$[\d,]+\.\d\d since last month/);
  // Its line of month-end totals, read out the same way as Net Worth's.
  await expect(investments.getByRole("figure")).toHaveAccessibleName(
    /^Investments, [A-Z][a-z]+( \d{4})?( to [A-Z][a-z]+( \d{4})?)?: \$[\d,]+( to \$[\d,]+)?$/,
  );
  await expect(investments.locator(".recharts-line").first()).toBeVisible();
  await expect(investments.getByRole("link", { name: "View investments" })).toHaveAttribute(
    "href",
    "/finance/investments",
  );

  const dueDates = page.getByRole("list", { name: "Due dates due soon or overdue" });
  // Overdue first. Rent can be Due Soon near the month's end, so only the rows the seed fixes are asserted.
  await expect(dueDates.getByRole("listitem").first()).toHaveAccessibleName("Water bill");
  await expect(dueDates.getByRole("listitem", { name: "Water bill" })).toContainText(
    /^OverdueWater bill\$68\.00Was due \w+ \d+, \d{4}$/,
  );
  await expect(dueDates.getByRole("listitem", { name: "Joint Citi Card payment" })).toContainText(
    /^Due soonJoint Citi Card payment\$642\.50Due \w+ \d+, \d{4}$/,
  );
  await expect(dueDates.getByRole("listitem", { name: "Home insurance premium" })).toContainText("Due soon");
  // Neither Due Soon nor Overdue: Autopay keeps the subscription from being Overdue.
  await expect(dueDates.getByRole("listitem", { name: "Property tax" })).toHaveCount(0);
  await expect(dueDates.getByRole("listitem", { name: "Streaming subscription" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Due dates" }).getByRole("link", { name: "All due dates" })).toBeVisible();

  const due = page.getByRole("list", { name: "Vehicles with maintenance due" });
  const truck = due.getByRole("listitem", { name: "Work truck" });
  await expect(truck).toContainText("OverdueOil change");
  await expect(truck).toContainText("OverdueRegistration renewal");
  await expect(truck).toContainText("Due soonCabin air filter");
  // Archived, so off the dashboard however overdue.
  await expect(page.getByRole("main")).not.toContainText("Old Corolla");

  const appointments = page.getByRole("list", { name: "Upcoming appointments" });
  await expect(appointments.getByRole("listitem", { name: "Dentist cleaning" })).toContainText("Elm Street Dental");
  await expect(appointments.getByRole("listitem", { name: "Oil change" })).toContainText("For Blue Civic: Oil change");
  // Cancelled.
  await expect(appointments.getByRole("listitem", { name: "Tire quote" })).toHaveCount(0);

  await expect(
    page.getByRole("list", { name: "Unread reminders" }).getByRole("listitem", { name: "Eye exam" }),
  ).toContainText("at Clear View Optometry");

  await truck.getByRole("link", { name: "Work truck" }).click();
  await expect(page.getByRole("heading", { name: "Work truck", level: 1 })).toBeVisible({ timeout: 20_000 });
});

test("on a wide screen, sets the finance cards in a row above two columns: Due dates and Vehicles, then Appointments and Reminders", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDashboard(page);

  const budget = await boxOf(page, "Budget");
  const netWorth = await boxOf(page, "Net Worth");
  const investments = await boxOf(page, "Investments");
  const dueDates = await boxOf(page, "Due dates");
  const vehicles = await boxOf(page, "Vehicles");
  const appointments = await boxOf(page, "Upcoming appointments");
  const reminders = await boxOf(page, "Unread reminders");
  // The finance cards in a row across the top.
  expect(netWorth.y).toBe(budget.y);
  expect(netWorth.x).toBeGreaterThan(budget.x + budget.width - 1);
  expect(investments.y).toBe(budget.y);
  expect(investments.x).toBeGreaterThan(netWorth.x + netWorth.width - 1);
  // Below them, Due dates over Vehicles on the left, and Upcoming appointments over Unread reminders on the right.
  expect(dueDates.y).toBeGreaterThanOrEqual(budget.y + budget.height);
  expect(appointments.y).toBe(dueDates.y);
  expect(appointments.x).toBeGreaterThan(dueDates.x + dueDates.width - 1);
  expect(vehicles.x).toBe(dueDates.x);
  expect(vehicles.y).toBeGreaterThanOrEqual(dueDates.y + dueDates.height);
  expect(reminders.x).toBe(appointments.x);
  expect(reminders.y).toBeGreaterThanOrEqual(appointments.y + appointments.height);
});

test("makes each whole finance card one link: Budget to this month's Budget Month, Net Worth and Investments to their pages", async ({
  page,
}) => {
  await openDashboard(page);

  // One link per card, so keyboard and screen-reader users meet each card once.
  const budget = page.getByRole("region", { name: "Budget" });
  await expect(budget.getByRole("link")).toHaveCount(1);
  await expect(budget.getByRole("link", { name: "View budget" })).toHaveAttribute(
    "href",
    /^\/finance\/budget\/\d{4}-\d\d$/,
  );
  const netWorth = page.getByRole("region", { name: "Net Worth" });
  await expect(netWorth.getByRole("link")).toHaveCount(1);
  await expect(netWorth.getByRole("link", { name: "View net worth" })).toHaveAttribute("href", "/finance/net-worth");
  const investments = page.getByRole("region", { name: "Investments" });
  await expect(investments.getByRole("link")).toHaveCount(1);
  await expect(investments.getByRole("link", { name: "View investments" })).toHaveAttribute(
    "href",
    "/finance/investments",
  );

  // A click anywhere on the card, here on its bar chart, which takes no clicks of its own, follows it.
  await budget.getByRole("img", { name: /^Income: / }).click({ force: true });
  await expect(page).toHaveURL(/\/finance\/budget\/\d{4}-\d\d$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^\w+ \d{4}$/);

  // Here on its line chart, which takes none either.
  await openDashboard(page);
  await netWorth.getByRole("figure").click({ force: true });
  await expect(page).toHaveURL(/\/finance\/net-worth$/, { timeout: 20_000 });

  // And here on its headline figure.
  await openDashboard(page);
  await investments.getByText("Investments total").click({ force: true });
  await expect(page).toHaveURL(/\/finance\/investments$/, { timeout: 20_000 });
});

test("links each Due Date listed to it on the Due Dates page", async ({ page }) => {
  await openDashboard(page);

  await page
    .getByRole("list", { name: "Due dates due soon or overdue" })
    .getByRole("link", { name: "Joint Citi Card payment" })
    .click();

  await expect(page).toHaveURL(/\/finance\/due-dates#due-date-[\w-]+$/, { timeout: 20_000 });
  await expect(page.locator(new URL(page.url()).hash)).toHaveAccessibleName("Joint Citi Card payment");
});

test("marks an unread Reminder read from the dashboard", async ({ page }) => {
  await openDashboard(page);
  const eyeExam = page.getByRole("list", { name: "Unread reminders" }).getByRole("listitem", { name: "Eye exam" });

  // A click before hydration does nothing, so it's retried until it takes.
  await clickUntil(eyeExam.getByRole("button", { name: "Mark read" }), () =>
    expect(eyeExam).toHaveCount(0, { timeout: TRY_TIMEOUT }),
  );
  await expect(page.getByRole("region", { name: "Unread reminders" })).toContainText("You’re all caught up.");
  await expect(page.getByRole("link", { name: "Reminders", exact: true })).toBeVisible();

  // Put the seeded unread Reminder back, for the flows after this one.
  await page.goto("/reminders");
  const inboxRow = page.getByRole("list", { name: "Reminders" }).getByRole("listitem", { name: "Eye exam" });
  await clickUntil(inboxRow.getByRole("button", { name: "Mark unread" }), () =>
    expect(inboxRow).toContainText("Unread", { timeout: TRY_TIMEOUT }),
  );
});

test("updates stale mileage from the dashboard prompt", async ({ page }) => {
  await openDashboard(page);
  const prompt = page.getByRole("region", { name: /^Work truck: mileage last updated \d+ days ago$/ });
  await expect(prompt).toBeVisible();

  const update = prompt.getByRole("button", { name: "Update mileage" });
  await actUntil(
    update,
    async () => {
      await prompt.getByLabel("Today’s mileage").fill("122,950", { timeout: TRY_TIMEOUT });
      await update.click({ timeout: TRY_TIMEOUT });
    },
    () => expect(prompt).toHaveCount(0, { timeout: TRY_TIMEOUT }),
  );

  // Put the seeded stale mileage back, for the flows after this one.
  await page.getByRole("link", { name: "Work truck" }).click();
  await expect(page.getByRole("heading", { name: "Work truck", level: 1 })).toBeVisible({ timeout: 20_000 });
  await page
    .getByRole("table", { name: "Mileage readings" })
    .getByRole("row")
    .filter({ hasText: "122,950 mi" })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(page.getByRole("region", { name: /Mileage last updated \d+ days ago/ })).toBeVisible();
});

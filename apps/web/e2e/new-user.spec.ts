import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { actUntil, clickUntil, openDialog, submitUntilSent, TRY_TIMEOUT } from "./retry";
import { bringAppointmentRemindersDue, runReminderSweep, verificationLink } from "./server";

// The journeys of someone new to Adulting, in order: signing up, setting up their finances, and getting Reminders.
// Each run signs up a new user. Its reminder sweeps send the demo user's Reminders due too, so playwright.config.ts
// runs this spec after all the others.
test.describe.configure({ mode: "serial" });
test.use({ timezoneId: "America/Denver" });

const NEW_USER_SESSION = fileURLToPath(new URL(".auth/new-user.json", import.meta.url));
const name = "Robin";
const email = `new-user-${Date.now()}@adulting.local`;
const password = "correct horse battery staple";

let broken: string[];

test.beforeEach(async ({ page }) => {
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

/** Today in Denver, the new user's time zone (set from the browser's), plus `days`, as YYYY-MM-DD. */
function denverDate(days = 0) {
  return new Date(Date.now() + days * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Denver" });
}

/** Saves the new user's Baselines through the API, for years the grid doesn't offer: this one and later. */
async function saveBaselines(page: Page, years: number[]) {
  const res = await page.request.put("/api/v1/baseline", {
    data: { years: years.map((year) => ({ year: String(year), incomeCents: 0, expenseCents: 0, balances: [] })) },
    headers: { origin: "http://localhost:3000" },
  });
  expect(res.ok()).toBe(true);
}

/** Signs in on the sign-in page; a click before hydration does nothing, so it's tried until `done` passes. */
async function signIn(page: Page, done: () => Promise<void>) {
  await page.goto("/sign-in");
  const button = page.getByRole("button", { name: "Sign in" });
  await actUntil(
    button,
    async () => {
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(password);
      await button.click({ timeout: TRY_TIMEOUT });
    },
    done,
  );
}

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("signs up from the homepage, verifies the email address, then signs in", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Create an account" }).first().click({ timeout: 20_000 });
    const create = page.getByRole("button", { name: "Create account" });
    await actUntil(
      create,
      async () => {
        await page.getByLabel("Name").fill(name);
        await page.getByLabel("Email").fill(email);
        await page.getByLabel(/^Password/).fill(password);
        await create.click({ timeout: TRY_TIMEOUT });
      },
      () => expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible({ timeout: TRY_TIMEOUT }),
    );
    await expect(page.getByText(`We sent a verification link to ${email}`)).toBeVisible();

    // Not until the address is verified.
    await signIn(page, () =>
      expect(page.getByText("Verify your email before signing in.")).toBeVisible({ timeout: TRY_TIMEOUT }),
    );

    // The emailed link verifies the address and signs the new user in.
    await page.goto(await verificationLink(email));
    await expect(page.getByText(`Welcome, ${name}`)).toBeVisible({ timeout: 20_000 });
    const budget = page.getByRole("region", { name: "Budget" });
    await expect(budget).toContainText("budget isn’t started yet");
    const netWorth = page.getByRole("region", { name: "Net Worth" });
    await expect(netWorth).toContainText("No accounts yet.");
    // With no Budget Month to open, the whole Budget card goes to where the first one is started.
    await expect(budget.getByRole("link", { name: "View budget" })).toHaveAttribute("href", "/finance/budget");
    // With no accounts, the whole Net Worth card still goes to the Net Worth page; its empty state links to where
    // they're added.
    await expect(netWorth.getByRole("link", { name: "View net worth" })).toHaveAttribute("href", "/finance/net-worth");
    await expect(netWorth.getByRole("link", { name: "Add your accounts" })).toHaveAttribute("href", "/finance/accounts");
    // The empty states' own links sit above their cards', and still go where they go.
    await netWorth.getByRole("link", { name: "Add your accounts" }).click();
    await expect(page).toHaveURL("/finance/accounts", { timeout: 20_000 });
    await page.goBack();
    await budget.getByRole("link", { name: "Start it" }).click();
    await expect(page).toHaveURL("/finance/budget", { timeout: 20_000 });
    await expect(page.getByRole("heading", { name: "Budget", level: 1 })).toBeVisible();

    await clickUntil(page.getByRole("button", { name: "Sign out" }), () =>
      expect(page).toHaveURL("/sign-in", { timeout: TRY_TIMEOUT }),
    );
    await signIn(page, () => expect(page.getByText(`Welcome, ${name}`)).toBeVisible({ timeout: TRY_TIMEOUT }));
    await page.context().storageState({ path: NEW_USER_SESSION });
  });
});

test.describe("signed in", () => {
  test.use({ storageState: NEW_USER_SESSION });

  test("sets up categories, a first Budget Month, a Collection with an Account, a snapshot and transactions, then sees the month's summary and its dashboard chart", async ({
    page,
  }) => {
    // Eight pages, each compiled on its first visit under `pnpm dev`.
    test.slow();
    await page.goto("/finance/categories");
    for (const [type, category] of [
      ["an income", "Paycheck"],
      ["an expense", "Groceries"],
    ] as const) {
      const field = page.getByLabel(`Add ${type} category`);
      const form = page.locator("form").filter({ has: field });
      await submitUntilSent(page, "POST", "/api/v1/categories", async () => {
        await field.fill(category);
        await form.getByRole("button", { name: "Add" }).click();
      });
      await expect(page.getByRole("listitem").filter({ hasText: category })).toBeVisible();
    }

    // The first month is in a Baseline's year, so starting it asks before removing that Baseline.
    await page.goto("/finance/budget");
    const month = await page.getByLabel("Start your first month").inputValue();
    const year = Number(month.slice(0, 4));
    await saveBaselines(page, [year]);
    const startMonth = page.getByRole("button", { name: "Start month" });
    const confirmation = await openDialog(page, startMonth, /^Start your budget in \w+ \d{4}\?$/);
    await expect(confirmation).toContainText(`so your ${year} Baseline will be removed.`);
    await confirmation.getByRole("button", { name: "Cancel" }).click();
    await expect(confirmation).toHaveCount(0);
    await expect(startMonth).toBeVisible();

    // Another Baseline is added while it asks, so it asks again with both.
    await openDialog(page, startMonth, /^Start your budget in/);
    await saveBaselines(page, [year, year + 1]);
    const remove = confirmation.getByRole("button", { name: "Remove and add month" });
    await remove.click();
    await expect(confirmation).toContainText(`so your ${year} and ${year + 1} Baselines will be removed.`);
    await remove.click();
    await expect(page).toHaveURL(`/finance/budget/${month}`, { timeout: 20_000 });
    await expect(confirmation).toHaveCount(0);
    const summary = page.getByRole("region", { name: "Summary" });
    await expect(summary).toContainText("There are no checking, savings or cash accounts here yet.");

    await page.goto("/finance/accounts");
    await submitUntilSent(page, "POST", "/api/v1/collections", async () => {
      await page.getByLabel("New collection").fill("Household");
      await page.getByRole("button", { name: "Add collection" }).click();
    });
    await expect(page.getByRole("heading", { name: "Household" })).toBeVisible();
    const collection = page.locator("section").filter({ has: page.getByRole("heading", { name: "Household" }) });
    await collection.getByLabel("Add an account").fill("Joint Checking");
    await collection.getByLabel("Account type").selectOption({ label: "Checking" });
    await collection.getByRole("button", { name: "Add", exact: true }).click();
    await expect(collection.getByRole("listitem").filter({ hasText: "Joint Checking" })).toBeVisible();

    // The summary asks for a snapshot, and links to where it's entered.
    await page.goto("/finance/budget");
    await expect(summary).toContainText("Add a balance snapshot to see this month's starting and ending balances.");
    await page.getByRole("link", { name: "Add a snapshot for Joint Checking" }).click();
    await expect(page.getByRole("heading", { name: "Joint Checking" })).toBeVisible({ timeout: 20_000 });
    const snapshot = await openDialog(page, page.getByRole("button", { name: "Record a balance" }), "Record a balance");
    await submitUntilSent(page, "POST", "/api/v1/balance-snapshots", async () => {
      await snapshot.getByLabel("Date", { exact: true }).fill(`${month}-01`);
      await snapshot.getByLabel("Balance", { exact: true }).fill("1,000");
      await snapshot.getByRole("button", { name: "Add" }).click();
    });
    await expect(snapshot).toHaveCount(0);
    await expect(page.getByRole("row").filter({ hasText: "$1,000.00" })).toBeVisible();

    await page.goto("/finance/transactions");
    for (const [description, amount, category] of [
      ["Paycheck", "2500", "Paycheck"],
      ["Weekly shop", "150", "Groceries"],
    ] as const) {
      const record = await openDialog(
        page,
        page.getByRole("button", { name: "Record a transaction" }),
        "Record a transaction",
      );
      await submitUntilSent(page, "POST", "/api/v1/transactions", async () => {
        await record.getByLabel("Amount").fill(amount);
        await record.getByLabel("Description").fill(description);
        await record.getByLabel("Category").selectOption({ label: category });
        await record.getByLabel("Account").selectOption({ label: "Joint Checking" });
        await record.getByRole("button", { name: "Add" }).click();
      });
      await expect(page.getByRole("row").filter({ hasText: description })).toBeVisible();
      await expect(record).toHaveCount(0);
    }

    await page.goto("/finance/budget");
    await expect(summary).toContainText(/Starting balance \([^)]+\)\$1,000\.00/);
    await expect(summary).toContainText("Income$2,500.00");
    await expect(summary).toContainText("Expenses$150.00");
    await expect(summary).toContainText("Ending balance$3,350.00");
    await expect(summary).toContainText("Saved this month$2,350.00");

    // The dashboard's Budget card charts the month: nothing planned yet, against what was recorded.
    await page.goto("/");
    const budget = page.getByRole("region", { name: "Budget" });
    await expect(budget).toContainText("Saved this month$2,350.00", { timeout: 20_000 });
    await expect(budget.getByRole("img")).toHaveAccessibleName(
      "Income: $0.00 planned, $2,500.00 actual. Expense: $0.00 planned, $150.00 actual.",
    );
  });

  test("adds an Appointment, downloads its .ics, and gets its Reminder", async ({ page }) => {
    test.slow();
    const title = "Annual checkup";
    await page.goto("/appointments");
    const form = await openDialog(
      page,
      page.getByRole("button", { name: "Add appointment", exact: true }),
      "Add an appointment",
    );
    const row = page.getByRole("list", { name: "Upcoming appointments" }).getByRole("listitem", { name: title });
    await form.getByLabel("Title", { exact: true }).fill(title);
    await form.getByLabel("Date", { exact: true }).fill(denverDate(1));
    await form.getByLabel("Time", { exact: true }).fill("09:30");
    await form.getByLabel("Location (optional)", { exact: true }).fill("Elm Street Clinic");
    await form.getByLabel("1 day before", { exact: true }).uncheck();
    await form.getByLabel("2 hours before", { exact: true }).uncheck();
    await form.getByLabel("15 minutes before", { exact: true }).check();
    await form.getByRole("button", { name: "Add appointment" }).click();
    await expect(form).toHaveCount(0);
    await expect(row).toBeVisible();
    await expect(row).toContainText("Reminders: 15 minutes before");

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      row.getByRole("link", { name: "Download .ics" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("annual-checkup.ics");
    const ics = await readFile(await download.path(), "utf8");
    expect(ics).toContain("SUMMARY:Annual checkup\r\n");
    // 9:30 in Denver is 15:30 or 16:30 UTC, by the time of year.
    expect(ics).toMatch(/\r\nDTSTART:\d{8}T1[56]3000Z\r\n/);

    // The Reminder is 15 minutes before it starts, tomorrow; the test brings that time forward instead of waiting.
    await bringAppointmentRemindersDue(email, title);
    runReminderSweep();

    await page.goto("/");
    await page.getByRole("link", { name: "Reminders (1 unread)" }).click({ timeout: 20_000 });
    const reminder = page.getByRole("list", { name: "Reminders" }).getByRole("listitem", { name: title });
    await expect(reminder).toContainText("Unread", { timeout: 20_000 });
    await expect(reminder).toContainText("9:30 AM at Elm Street Clinic");
  });

  test("adds a Due Date, sees it Due Soon on the dashboard and gets its Reminder", async ({ page }) => {
    test.slow();
    await page.goto("/");
    const section = page.getByRole("region", { name: "Due dates" });
    await expect(section).toContainText("No due dates yet.", { timeout: 20_000 });
    await section.getByRole("link", { name: "Add a due date" }).click();
    await expect(page).toHaveURL(/\/finance\/due-dates$/, { timeout: 20_000 });
    const row = page.getByRole("list", { name: "Due dates" }).getByRole("listitem", { name: "Water bill" });
    const form = await openDialog(page, page.getByRole("button", { name: "Add a due date" }), "Add a due date");
    // Due tomorrow, within the 3 days it reminds before, so the next sweep sends its Reminder.
    await submitUntilSent(page, "POST", "/api/v1/due-dates", async () => {
      await form.getByLabel("Title").fill("Water bill");
      await form.getByLabel("Due on").fill(denverDate(1));
      await form.getByLabel("Amount (optional)").fill("45");
      await form.getByLabel("Account (optional)").selectOption({ label: "Joint Checking" });
      await form.getByRole("button", { name: "Add" }).click();
    });
    await expect(row).toBeVisible();
    await expect(row).toContainText("reminds 3 days before");

    await page.goto("/");
    await expect(
      page.getByRole("list", { name: "Due dates due soon or overdue" }).getByRole("listitem", { name: "Water bill" }),
    ).toContainText(/^Due soonWater bill\$45\.00Due \w+ \d+, \d{4}$/, { timeout: 20_000 });

    runReminderSweep();

    await page.goto("/reminders");
    const reminder = page.getByRole("list", { name: "Reminders" }).getByRole("listitem", { name: "Water bill is due" });
    await expect(reminder).toContainText("Unread", { timeout: 20_000 });
    await expect(reminder).toContainText("$45.00 · Joint Checking");
  });
});

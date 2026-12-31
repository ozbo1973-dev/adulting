import { expect, test, type Locator, type Page } from "@playwright/test";
import { clickUntil, confirmDelete, confirmDialog, openDialog, TRY_TIMEOUT } from "./retry";

// One flow per finance page, each sending every HTTP method the page uses through Next to the API.
// Each starts signed in as the demo user (see sign-in.setup.ts).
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

/** Saves the demo user's Baselines through the API, for a run the grid can't make (one with a gap); none deletes them. */
async function setBaselines(page: Page, years: string[]) {
  const headers = { origin: "http://localhost:3000" };
  const res =
    years.length === 0
      ? await page.request.delete("/api/v1/baseline", { headers })
      : await page.request.put("/api/v1/baseline", {
          data: { years: years.map((year) => ({ year, incomeCents: 0, expenseCents: 0, balances: [] })) },
          headers,
        });
  expect(res.ok()).toBe(true);
}

/**
 * Opens a list's Filters panel. A click before hydration does nothing, so it's tried again, but only while the panel
 * is closed: another click once it's open would close it.
 */
async function openFilters(page: Page) {
  const button = page.getByRole("button", { name: "Filters", exact: true });
  await expect(async () => {
    if ((await button.getAttribute("aria-expanded")) !== "true") await button.click({ timeout: TRY_TIMEOUT });
    await expect(button).toHaveAttribute("aria-expanded", "true", { timeout: TRY_TIMEOUT });
  }).toPass();
}

/** Submits the open Filters panel, which closes once the list shows the new filters. */
async function applyFilters(page: Page) {
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(page.getByRole("button", { name: "Filters", exact: true })).toHaveAttribute("aria-expanded", "false");
}

/** The row beside the Filters button: its chips and Clear filters. A chip's name can also be in the list below. */
function filterChips(page: Page) {
  return page.getByRole("button", { name: "Filters", exact: true }).locator("..");
}

/** The Year selector's years, Baselines first, each a link but the one in view. */
function yearItems(page: Page) {
  return page.getByRole("navigation", { name: "Year" }).locator("a, [aria-current=page]");
}

/** Opens Year Totals for the Budget's first year, the one compared with the Baseline, and returns it, "YYYY". */
async function openFirstYear(page: Page) {
  await page.goto("/finance/year-totals");
  const year = (await yearItems(page).filter({ hasNotText: "(Baseline)" }).first().textContent())!.slice(0, 4);
  await page.goto(`/finance/year-totals?year=${year}`);
  return year;
}

/** Clicks Save on the Baseline page until the save goes through: a click before hydration sends nothing. */
async function saveBaseline(page: Page) {
  await expect(async () => {
    const saved = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/v1/baseline" && response.request().method() === "PUT",
      { timeout: 1_000 },
    );
    await page.getByRole("button", { name: "Save Baseline" }).click();
    expect((await saved).ok()).toBe(true);
  }).toPass();
}

function formWith(page: Page, label: string) {
  return page.locator("form").filter({ has: page.getByLabel(label) });
}

test("adds, renames and deletes a category", async ({ page }) => {
  await page.goto("/finance/categories");
  const form = formWith(page, "Add an expense category");
  await form.getByLabel("Add an expense category").fill("Pet care");
  await form.getByRole("button", { name: "Add" }).click();

  const row = page.getByRole("listitem").filter({ hasText: "Pet care" });
  await row.getByRole("button", { name: "Rename" }).click();
  // While renaming, the name is only in the field, so the row is found by its form.
  await page.getByLabel("Category name").fill("");
  await formWith(page, "Category name").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Enter a category name")).toBeVisible();
  await formWith(page, "Category name").getByRole("button", { name: "Cancel" }).click();
  await expect(row).toBeVisible();
  await expect(page.getByText("Enter a category name")).toHaveCount(0);

  await row.getByRole("button", { name: "Rename" }).click();
  await page.getByLabel("Category name").fill("Pet supplies");
  await formWith(page, "Category name").getByRole("button", { name: "Save" }).click();

  const renamed = page.getByRole("listitem").filter({ hasText: "Pet supplies" });
  await confirmDelete(page, renamed.getByRole("button", { name: "Delete" }));
  await expect(renamed).toHaveCount(0);
});

test("adds a category to this month, plans an amount and removes it", async ({ page }) => {
  await page.goto("/finance/categories");
  await formWith(page, "Add an expense category").getByLabel("Add an expense category").fill("Gym");
  await formWith(page, "Add an expense category").getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Gym" })).toBeVisible();

  await page.goto("/finance/budget");
  const row = page.getByRole("row").filter({ hasText: "Gym" });
  await row.getByRole("button", { name: "Add to this month" }).click();
  await expect(row.getByRole("button", { name: "Edit" })).toBeVisible();

  await row.getByRole("button", { name: "Edit" }).click();
  await row.getByLabel("Planned for Gym").fill("-1");
  await row.getByRole("button", { name: "Save" }).click();
  await expect(row).toContainText("Enter a planned amount of zero or more");
  await row.getByRole("button", { name: "Cancel" }).click();
  await expect(row).not.toContainText("Enter a planned amount of zero or more");

  await row.getByRole("button", { name: "Edit" }).click();
  await row.getByLabel("Planned for Gym").fill("45.50");
  await row.getByRole("button", { name: "Save" }).click();
  await expect(row).toContainText("$45.50");

  await row.getByRole("button", { name: "Remove" }).click();
  await expect(row.getByRole("button", { name: "Add to this month" })).toBeVisible();
});

test("deletes a category only planned at $0, and offers no Delete on one with history", async ({ page }) => {
  await page.goto("/finance/categories");
  await formWith(page, "Add an expense category").getByLabel("Add an expense category").fill("Hobbies");
  await formWith(page, "Add an expense category").getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Hobbies" })).toBeVisible();

  await page.goto("/finance/budget");
  const planned = page.getByRole("row").filter({ hasText: "Hobbies" });
  await planned.getByRole("button", { name: "Add to this month" }).click();
  await expect(planned.getByRole("button", { name: "Edit" })).toBeVisible();
  await expect(planned).toContainText("$0.00");

  await page.goto("/finance/categories");
  const hobbies = page.getByRole("listitem").filter({ hasText: "Hobbies" });
  await confirmDelete(page, hobbies.getByRole("button", { name: "Delete" }));
  await expect(hobbies).toHaveCount(0);

  // The seeded archived Category has planned amounts and Transactions, so it can only be restored.
  const magazine = page
    .getByRole("list", { name: "Archived categories" })
    .getByRole("listitem")
    .filter({ hasText: "Magazine subscription" });
  await expect(magazine.getByRole("button", { name: "Restore" })).toBeVisible();
  await expect(magazine.getByRole("button", { name: "Delete" })).toHaveCount(0);
});

test("adds a collection with an account, renames the account, then deletes both", async ({ page }) => {
  await page.goto("/finance/accounts");
  await page.getByLabel("New collection").fill("Holiday fund");
  await page.getByRole("button", { name: "Add collection" }).click();

  const collection = page.locator("section").filter({ has: page.getByRole("heading", { name: "Holiday fund" }) });
  await collection.getByLabel("Add an account").fill("Ally Savings");
  await collection.getByRole("button", { name: "Add", exact: true }).click();

  const account = collection.getByRole("listitem").filter({ hasText: "Ally Savings" });
  const edit = await openDialog(page, account.getByRole("button", { name: "Edit" }), "Edit Ally Savings");
  await edit.getByLabel("Account name", { exact: true }).fill("Ally High Yield");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toHaveCount(0);
  const renamed = collection.getByRole("listitem").filter({ hasText: "Ally High Yield" });
  await confirmDelete(page, renamed.getByRole("button", { name: "Delete" }));
  await expect(renamed).toHaveCount(0);

  await collection.getByRole("button", { name: "Rename" }).click();
  await page.getByLabel("Collection name").fill("");
  await formWith(page, "Collection name").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Enter a collection name")).toBeVisible();
  await formWith(page, "Collection name").getByRole("button", { name: "Cancel" }).click();
  await expect(collection).toBeVisible();
  await expect(page.getByText("Enter a collection name")).toHaveCount(0);

  await confirmDelete(page, collection.getByRole("button", { name: "Delete" }));
  await expect(collection).toHaveCount(0);
});

function websiteOf(scope: Page | Locator, host: string) {
  return scope.getByRole("link", { name: `Open the website ${host} in a new tab` });
}

test("gives an account a Website, shown on the list and the account's page, then clears it", async ({ page }) => {
  await page.goto("/finance/accounts");
  await page.getByLabel("New collection").fill("E2E websites");
  await page.getByRole("button", { name: "Add collection" }).click();
  const collection = page.locator("section").filter({ has: page.getByRole("heading", { name: "E2E websites" }) });
  await collection.getByLabel("Add an account").fill("E2E Bank");
  await collection.getByLabel("Website (optional)").fill("bank.example.com");
  await collection.getByRole("button", { name: "Add", exact: true }).click();

  const account = collection.getByRole("listitem").filter({ hasText: "E2E Bank" });
  const listed = websiteOf(account, "bank.example.com");
  await expect(listed).toHaveAttribute("href", "https://bank.example.com");
  await expect(listed).toHaveText("bank.example.com");

  // An address that isn't a website is turned away before it's sent, and the dialog stays open with the error.
  const edit = await openDialog(page, account.getByRole("button", { name: "Edit" }), "Edit E2E Bank");
  await edit.getByLabel("Website (optional)", { exact: true }).fill("javascript:alert(1)");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit.getByRole("alert")).toHaveText("Enter a website address");
  await edit.getByLabel("Website (optional)", { exact: true }).fill("https://www.online.example.com/login");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toHaveCount(0);
  const changed = websiteOf(account, "online.example.com");
  await expect(changed).toHaveAttribute("href", "https://www.online.example.com/login");

  await account.getByRole("link", { name: "E2E Bank" }).click();
  // `pnpm dev` compiles the account page on its first visit, which can outlast the default wait.
  await expect(page.getByRole("heading", { name: "E2E Bank" })).toBeVisible({ timeout: 20_000 });
  const onPage = websiteOf(page, "online.example.com");
  await expect(onPage).toHaveAttribute("href", "https://www.online.example.com/login");
  await expect(onPage).toHaveAttribute("target", "_blank");
  await expect(onPage).toHaveAttribute("rel", "noopener noreferrer");
  await expect(onPage).toHaveAttribute("title", "https://www.online.example.com/login");

  await page.goto("/finance/accounts");
  const clear = await openDialog(page, account.getByRole("button", { name: "Edit" }), "Edit E2E Bank");
  await clear.getByLabel("Website (optional)", { exact: true }).fill("");
  await clear.getByRole("button", { name: "Save" }).click();
  await expect(clear).toHaveCount(0);
  await expect(account.getByRole("link", { name: /Open the website/ })).toHaveCount(0);

  await confirmDelete(page, account.getByRole("button", { name: "Delete" }));
  await expect(account).toHaveCount(0);
  await confirmDelete(page, collection.getByRole("button", { name: "Delete" }));
  await expect(collection).toHaveCount(0);
});

test("records, edits and deletes an account's balance, each in a dialog", async ({ page }) => {
  await page.goto("/finance/accounts");
  await page.getByLabel("New collection").fill("E2E balances");
  await page.getByRole("button", { name: "Add collection" }).click();
  const collection = page.locator("section").filter({ has: page.getByRole("heading", { name: "E2E balances" }) });
  await collection.getByLabel("Add an account").fill("E2E Savings");
  await collection.getByLabel("Account type").selectOption({ label: "Savings" });
  await collection.getByRole("button", { name: "Add", exact: true }).click();
  await collection.getByRole("link", { name: "E2E Savings" }).click();
  // `pnpm dev` compiles the account page on its first visit, which can outlast the default wait.
  await expect(page.getByRole("heading", { name: "E2E Savings" })).toBeVisible({ timeout: 20_000 });

  // The button is there with no balances yet; a failed save keeps the dialog open with the error inside.
  const record = await openDialog(page, page.getByRole("button", { name: "Record a balance" }), "Record a balance");
  await record.getByLabel("Balance", { exact: true }).fill("lots");
  await record.getByRole("button", { name: "Add" }).click();
  await expect(record.getByRole("alert")).toHaveText("Enter an amount in dollars and cents");
  await record.getByLabel("Balance", { exact: true }).fill("1,234.56");
  await record.getByRole("button", { name: "Add" }).click();
  await expect(record).toHaveCount(0);
  const row = page.getByRole("row").filter({ hasText: "$1,234.56" });
  await expect(row).toBeVisible();

  // Esc closes the edit without saving it.
  let edit = await openDialog(page, row.getByRole("button", { name: "Edit" }), /^Edit the balance for /);
  await expect(edit.getByLabel("Balance", { exact: true })).toHaveValue("1234.56");
  await edit.getByLabel("Balance", { exact: true }).fill("9");
  await page.keyboard.press("Escape");
  await expect(edit).toHaveCount(0);
  await expect(row).toBeVisible();

  edit = await openDialog(page, row.getByRole("button", { name: "Edit" }), /^Edit the balance for /);
  await edit.getByLabel("Balance", { exact: true }).fill("2,000");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toHaveCount(0);
  const edited = page.getByRole("row").filter({ hasText: "$2,000.00" });
  await confirmDelete(page, edited.getByRole("button", { name: "Delete" }));
  await expect(edited).toHaveCount(0);

  await page.goto("/finance/accounts");
  const account = collection.getByRole("listitem").filter({ hasText: "E2E Savings" });
  await confirmDelete(page, account.getByRole("button", { name: "Delete" }));
  await expect(account).toHaveCount(0);
  await confirmDelete(page, collection.getByRole("button", { name: "Delete" }));
  await expect(collection).toHaveCount(0);
});

test("records, edits, finds and deletes a transaction", async ({ page }) => {
  await page.goto("/finance/transactions");
  const form = await openDialog(
    page,
    page.getByRole("button", { name: "Record a transaction" }),
    "Record a transaction",
  );
  await form.getByLabel("Amount").fill("12.34");
  await form.getByLabel("Description").fill("E2E coffee");
  await form.getByLabel("Category").selectOption({ label: "Dining out" });
  await form.getByLabel("Account").selectOption({ label: "Wells Fargo Joint" });
  await form.getByRole("button", { name: "Add" }).click();

  const row = page.getByRole("row").filter({ hasText: "E2E coffee" });
  await expect(row).toContainText("$12.34");
  await expect(form).toHaveCount(0);
  await row.getByRole("button", { name: "Edit" }).click();
  const edit = page.getByRole("dialog", { name: "Edit E2E coffee" });
  await expect(edit.getByLabel("Amount")).toHaveValue("12.34");
  await edit.getByLabel("Amount").fill("15");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toHaveCount(0);
  await expect(row).toContainText("$15.00");

  await expect(page.getByRole("link", { name: "Clear filters" })).toHaveCount(0);
  await openFilters(page);
  await page.getByLabel("Search descriptions").fill("e2e coffee");
  await page.getByLabel("Category", { exact: true }).selectOption({ label: "Dining out" });
  await applyFilters(page);
  await expect(page).toHaveURL(/q=e2e\+coffee/);
  await expect(page.getByLabel("Search descriptions")).toBeHidden();
  await expect(filterChips(page).getByText("“e2e coffee”", { exact: true })).toBeVisible();
  await expect(filterChips(page).getByText("Dining out", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Clear filters" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "1 transaction" })).toBeVisible();

  await confirmDelete(page, row.getByRole("button", { name: "Delete" }));
  await expect(row).toHaveCount(0);
});

test("records, edits, finds and deletes a transfer", async ({ page }) => {
  await page.goto("/finance/transfers");
  const form = await openDialog(page, page.getByRole("button", { name: "Record a transfer" }), "Record a transfer");
  await form.getByLabel("Amount").fill("250");
  await form.getByLabel("From", { exact: true }).selectOption({ label: "Wells Fargo Joint" });
  await form.getByLabel("To", { exact: true }).selectOption({ label: "Ally Savings" });
  await form.getByLabel("Description (optional)").fill("E2E rainy day");
  await form.getByRole("button", { name: "Add" }).click();

  const row = page.getByRole("row").filter({ hasText: "E2E rainy day" });
  await expect(row).toContainText("$250.00");
  await expect(row).toContainText("Wells Fargo Joint (Personal) → Ally Savings (Personal)");
  await expect(form).toHaveCount(0);
  await row.getByRole("button", { name: "Edit" }).click();
  const edit = page.getByRole("dialog", { name: "Edit E2E rainy day" });
  await expect(edit.getByLabel("Amount")).toHaveValue("250.00");
  await edit.getByLabel("Amount").fill("300");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toHaveCount(0);
  await expect(row).toContainText("$300.00");

  await expect(page.getByRole("link", { name: "Clear filters" })).toHaveCount(0);
  await openFilters(page);
  await page.getByLabel("Search descriptions").fill("e2e rainy");
  await page.getByLabel("Account (from or to)").selectOption({ label: "Ally Savings" });
  await applyFilters(page);
  await expect(page).toHaveURL(/q=e2e\+rainy/);
  await expect(page.getByLabel("Search descriptions")).toBeHidden();
  await expect(filterChips(page).getByText("“e2e rainy”", { exact: true })).toBeVisible();
  await expect(filterChips(page).getByText("Ally Savings", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Clear filters" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "1 transfer" })).toBeVisible();

  await confirmDelete(page, row.getByRole("button", { name: "Delete" }));
  await expect(row).toHaveCount(0);
});

function openAddDueDate(page: Page) {
  return openDialog(page, page.getByRole("button", { name: "Add a due date" }), "Add a due date");
}

test("adds, edits and deletes a due date, listing its next occurrences and its category", async ({ page }) => {
  await page.goto("/finance/due-dates");
  // The seed's Due Dates, soonest first.
  await expect(page.getByRole("table", { name: "Upcoming due dates" })).toContainText("Joint Citi Card payment");
  // Due within its 4 days: Due Soon, on its row and on its next date, as a warning Badge as on Reminders.
  await expect(
    page
      .getByRole("list", { name: "Due dates" })
      .getByRole("listitem", { name: "Joint Citi Card payment" })
      .getByText("Due soon", { exact: true }),
  ).toHaveAttribute("data-variant", "warning");
  await expect(
    page
      .getByRole("table", { name: "Upcoming due dates" })
      .getByRole("row", { name: /Joint Citi Card payment/ })
      .first()
      .getByText("Due soon", { exact: true }),
  ).toHaveAttribute("data-variant", "warning");
  await expect(
    page
      .getByRole("list", { name: "Due dates" })
      .getByRole("listitem", { name: "Estimated tax payment" })
      .getByText("Due soon"),
  ).toHaveCount(0);

  const dueDates = page.getByRole("list", { name: "Due dates" });
  const row = dueDates.getByRole("listitem", { name: "E2E water bill" });
  const form = await openAddDueDate(page);
  await form.getByLabel("Title").fill("E2E water bill");
  await form.getByLabel("Repeats").selectOption({ label: "Monthly" });
  await form.getByLabel("Amount (optional)").fill("45");
  await form.getByLabel("Account (optional)").selectOption({ label: "Wells Fargo Joint" });
  await form.getByLabel("Category (optional)").selectOption({ label: "Utilities" });
  await form.getByRole("button", { name: "Add" }).click();
  await expect(form).toHaveCount(0);
  await expect(row).toBeVisible();
  await expect(row).toContainText("$45.00");
  await expect(row).toContainText("Wells Fargo Joint · Utilities");
  await expect(row).toContainText("reminds 3 days before");
  await expect(
    page
      .getByRole("table", { name: "Upcoming due dates" })
      .getByRole("row", { name: /E2E water bill/ })
      .first(),
  ).toContainText("Utilities");

  await row.getByRole("button", { name: "Edit" }).click();
  const edit = page.getByRole("dialog", { name: "Edit E2E water bill" });
  await expect(edit.getByLabel("Amount (optional)")).toHaveValue("45.00");
  await edit.getByLabel("Amount (optional)").fill("50");
  await edit.getByLabel("Remind me (days before)").fill("5");
  // Only expense Categories are offered.
  await expect(edit.getByLabel("Category (optional)").getByRole("option", { name: "Salary" })).toHaveCount(0);
  await edit.getByLabel("Category (optional)").selectOption({ label: "No category" });
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toHaveCount(0);
  await expect(row).toContainText("$50.00");
  await expect(row).toContainText("reminds 5 days before");
  await expect(row).not.toContainText("Utilities");

  await confirmDelete(page, row.getByRole("button", { name: "Delete" }));
  await expect(row).toHaveCount(0);
});

test("marks a due date's next date paid, clearing its Due Soon, and undoes it", async ({ page }) => {
  await page.goto("/finance/due-dates");
  const row = page.getByRole("list", { name: "Due dates" }).getByRole("listitem", { name: "E2E phone bill" });
  const upcoming = page.getByRole("table", { name: "Upcoming due dates" }).getByRole("row", { name: /E2E phone bill/ });
  // Due today, the form's date unless changed: Due Soon.
  const form = await openAddDueDate(page);
  await form.getByLabel("Title").fill("E2E phone bill");
  await form.getByRole("button", { name: "Add" }).click();
  await expect(row).toBeVisible();
  await expect(row.getByText("Due soon", { exact: true })).toBeVisible();
  await expect(upcoming.getByText("Due soon", { exact: true })).toBeVisible();

  await row.getByRole("button", { name: /^Mark .* paid$/ }).click();
  // Closing the Transaction it offers, here by Esc, skips it: the date stays paid.
  const offer = page.getByRole("dialog", { name: /^Record E2E phone bill transaction for / });
  await expect(offer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(offer).toHaveCount(0);
  await expect(row.getByText("Due soon", { exact: true })).toHaveCount(0);
  await expect(upcoming.getByText("Due soon", { exact: true })).toHaveCount(0);
  await expect(upcoming.getByRole("button", { name: /^Undo .* paid$/ })).toBeVisible();

  await row.getByRole("button", { name: /^Undo .* paid$/ }).click();
  await expect(row.getByText("Due soon", { exact: true })).toBeVisible();
  await expect(upcoming.getByText("Due soon", { exact: true })).toBeVisible();

  await confirmDelete(page, row.getByRole("button", { name: "Delete" }));
  await expect(row).toHaveCount(0);
});

test("marks a due date paid and saves the transaction it offers, skipping it and recording it later", async ({
  page,
}) => {
  await page.goto("/finance/due-dates");
  const row = page.getByRole("list", { name: "Due dates" }).getByRole("listitem", { name: "E2E gas bill" });
  // Due today, the form's date unless changed.
  const form = await openAddDueDate(page);
  await form.getByLabel("Title").fill("E2E gas bill");
  await form.getByLabel("Repeats").selectOption({ label: "Monthly" });
  await form.getByLabel("Amount (optional)").fill("61.25");
  await form.getByLabel("Account (optional)").selectOption({ label: "Wells Fargo Joint" });
  await form.getByLabel("Category (optional)").selectOption({ label: "Utilities" });
  await form.getByRole("button", { name: "Add" }).click();
  await expect(row).toBeVisible();

  // Marking it paid offers its Transaction, prefilled from the Due Date; skipping leaves it paid with none.
  const dates = row.getByRole("list", { name: "E2E gas bill dates" });
  const today = dates.getByRole("listitem").first();
  await today.getByRole("button", { name: /^Mark .* paid$/ }).click();
  const offer = page.getByRole("dialog", { name: /^Record E2E gas bill transaction for / });
  await expect(offer.getByLabel("Description")).toHaveValue("E2E gas bill");
  await expect(offer.getByLabel("Amount")).toHaveValue("61.25");
  await expect(offer.getByLabel("Category").locator("option:checked")).toHaveText("Utilities");
  await expect(offer.getByLabel("Account", { exact: true }).locator("option:checked")).toHaveText("Wells Fargo Joint");
  await offer.getByRole("button", { name: "Skip" }).click();
  await expect(offer).toHaveCount(0);
  await expect(today.getByRole("button", { name: /^Undo .* paid$/ })).toBeVisible();

  // Recorded later, with the amount actually paid.
  await today.getByRole("button", { name: /^Record transaction for / }).click();
  await offer.getByLabel("Amount").fill("63.40");
  await offer.getByRole("button", { name: "Save transaction" }).click();
  await expect(offer).toHaveCount(0);
  await expect(today).toContainText("Transaction recorded");

  await page.goto("/finance/transactions");
  const transaction = page.getByRole("row").filter({ hasText: "E2E gas bill" });
  await expect(transaction).toContainText("$63.40");
  await expect(transaction).toContainText("Utilities");
  // Deleting the Transaction leaves the date paid, to record again.
  await confirmDelete(page, transaction.getByRole("button", { name: "Delete" }));
  await expect(transaction).toHaveCount(0);

  await page.goto("/finance/due-dates");
  await expect(today.getByRole("button", { name: /^Record transaction for / })).toBeVisible();
  await confirmDelete(page, row.getByRole("button", { name: "Delete" }));
  await expect(row).toHaveCount(0);
});

test("asks before undoing a paid date with a transaction, deleting both, and undoes one without at once", async ({
  page,
}) => {
  await page.goto("/finance/due-dates");
  const row = page.getByRole("list", { name: "Due dates" }).getByRole("listitem", { name: "E2E water bill" });
  const form = await openAddDueDate(page);
  await form.getByLabel("Title").fill("E2E water bill");
  await form.getByLabel("Repeats").selectOption({ label: "Monthly" });
  await form.getByLabel("Amount (optional)").fill("48.10");
  await form.getByLabel("Account (optional)").selectOption({ label: "Wells Fargo Joint" });
  await form.getByLabel("Category (optional)").selectOption({ label: "Utilities" });
  await form.getByRole("button", { name: "Add" }).click();
  await expect(row).toBeVisible();

  const today = row.getByRole("list", { name: "E2E water bill dates" }).getByRole("listitem").first();
  const offer = page.getByRole("dialog", { name: /^Record E2E water bill transaction for / });
  const undo = today.getByRole("button", { name: /^Undo .* paid$/ });
  const mark = today.getByRole("button", { name: /^Mark .* paid$/ });
  const asking = page.getByRole("dialog", { name: "Undo paid?" });

  // Without a transaction, undoing asks nothing.
  await mark.click();
  await offer.getByRole("button", { name: "Skip" }).click();
  await undo.click();
  await expect(mark).toBeVisible();
  await expect(asking).toHaveCount(0);

  await mark.click();
  await offer.getByLabel("Amount").fill("49.75");
  await offer.getByRole("button", { name: "Save transaction" }).click();
  await expect(offer).toHaveCount(0);
  await expect(today).toContainText("Transaction recorded");

  await undo.click();
  await expect(asking).toContainText("This also deletes the $49.75 transaction recorded for it.");
  await asking.getByRole("button", { name: "Cancel" }).click();
  await expect(asking).toHaveCount(0);
  await expect(today).toContainText("Transaction recorded");
  await expect(undo).toBeVisible();

  await confirmDialog(page, undo, "Undo paid?", "Undo paid");
  await expect(mark).toBeVisible();
  await expect(today).not.toContainText("Transaction recorded");
  await page.goto("/finance/transactions");
  await expect(page.getByRole("row").filter({ hasText: "E2E water bill" })).toHaveCount(0);

  await page.goto("/finance/due-dates");
  await confirmDelete(page, row.getByRole("button", { name: "Delete" }));
  await expect(row).toHaveCount(0);
});

test("lists an Overdue due date first, clears it when its date is marked paid, brings it back on undo, and keeps Autopay ones Due Soon", async ({
  page,
}) => {
  await page.goto("/finance/due-dates");
  const dueDates = page.getByRole("list", { name: "Due dates" });
  // The seed's Water bill has one date passed unpaid, its latest passed: listed first among its dates, then its next.
  const water = dueDates.getByRole("listitem", { name: "Water bill", exact: true });
  await expect(dueDates.getByRole("listitem").first()).toHaveAccessibleName("Water bill");
  const waterDates = water.getByRole("list", { name: "Water bill dates" });
  await expect(waterDates.getByRole("listitem")).toHaveCount(2);
  const passed = waterDates.getByRole("listitem").first();
  // One Overdue badge, the row's own, not one per date.
  await expect(water.getByText("Overdue", { exact: true })).toHaveCount(1);
  await expect(water.getByText("Overdue", { exact: true })).toHaveAttribute("data-variant", "destructive");
  await expect(waterDates.getByText("Overdue", { exact: true })).toHaveCount(0);

  // Marking it paid offers its Transaction; clicking outside that skips it.
  const offer = await openDialog(
    page,
    passed.getByRole("button", { name: /^Mark .* paid$/ }),
    /^Record Water bill transaction for /,
  );
  await expect(water.getByText("Overdue", { exact: true })).toHaveCount(0);
  await page.mouse.click(5, 5);
  await expect(offer).toHaveCount(0);
  // Still listed, paid, so marking it can be undone; undone, it's Overdue again, as the seed left it.
  await expect(passed).toContainText("Was due");
  await passed.getByRole("button", { name: /^Undo .* paid$/ }).click();
  await expect(water.getByText("Overdue", { exact: true })).toBeVisible();
  await expect(passed.getByRole("button", { name: /^Mark .* paid$/ })).toBeVisible();

  // A new one on Autopay, due today: Due Soon, and marked as Autopay.
  const autopay = dueDates.getByRole("listitem", { name: "E2E autopay bill" });
  const form = await openAddDueDate(page);
  await form.getByLabel("Title").fill("E2E autopay bill");
  await form.getByLabel(/^Autopay/).check();
  await form.getByRole("button", { name: "Add" }).click();
  await expect(autopay).toBeVisible();
  await expect(autopay).toContainText("Autopay");
  await expect(autopay.getByText("Due soon", { exact: true })).toBeVisible();

  await confirmDelete(page, autopay.getByRole("button", { name: "Delete" }));
  await expect(autopay).toHaveCount(0);
});

test("refuses a due date amount it can't read, on adding and editing", async ({ page }) => {
  await page.goto("/finance/due-dates");
  const dueDates = page.getByRole("list", { name: "Due dates" });
  // A failed save keeps the dialog open with the refusal inside; Esc closes it.
  const form = await openAddDueDate(page);
  await form.getByLabel("Title").fill("E2E unreadable amount");
  await form.getByLabel("Amount (optional)").fill("12.3.4");
  await form.getByRole("button", { name: "Add" }).click();
  await expect(form.getByRole("alert")).toHaveText("Enter an amount in dollars and cents");
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  await expect(dueDates.getByRole("listitem", { name: "E2E unreadable amount" })).toHaveCount(0);

  // The seed's Due Date keeps its amount when an edit's amount can't be read.
  const row = dueDates.getByRole("listitem", { name: "Joint Citi Card payment" });
  await expect(row).toContainText("$642.50");
  await row.getByRole("button", { name: "Edit" }).click();
  const edit = page.getByRole("dialog", { name: "Edit Joint Citi Card payment" });
  await edit.getByLabel("Amount (optional)").fill("abc");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit.getByRole("alert")).toHaveText("Enter an amount in dollars and cents");
  await edit.getByRole("button", { name: "Cancel" }).click();
  await expect(edit).toHaveCount(0);
  await expect(row).toContainText("$642.50");
});

test("shows a month's planned and actual amounts", async ({ page }) => {
  await page.goto("/finance/budget");
  const income = page.getByRole("table").filter({ hasText: "Salary" });
  await expect(income.getByRole("columnheader", { name: "Planned" })).toBeVisible();
  await expect(income.getByRole("columnheader", { name: "Actual" })).toBeVisible();
  await expect(income.getByRole("row").filter({ hasText: "Salary" })).toContainText("$");

  await page.getByRole("link", { name: "View this month’s transactions" }).click();
  await expect(page.getByRole("row").filter({ hasText: "Payroll deposit" })).toBeVisible();
});

test("summarizes a month for the whole budget or one collection, prompting for a missing snapshot", async ({
  page,
}) => {
  await page.goto("/finance/budget");
  const summary = page.getByRole("region", { name: "Summary" });
  await expect(summary).toContainText("Starting balance");
  await expect(summary).toContainText("Ending balance");

  await expect(async () => {
    await page.getByLabel("Collection").selectOption({ label: "Rental property" });
    await expect(page).toHaveURL(/collectionId=/, { timeout: 1_000 });
  }).toPass();
  await expect(summary).toContainText("Transfers in");
  await expect(summary).toContainText("Net transfers");
  await expect(page.getByRole("link", { name: "View this month’s transactions" })).toHaveAttribute(
    "href",
    /collectionId=/,
  );

  // A Collection whose only cash Account has no snapshot yet.
  await page.goto("/finance/accounts");
  await page.getByLabel("New collection").fill("E2E summary");
  await page.getByRole("button", { name: "Add collection" }).click();
  const collection = page.locator("section").filter({ has: page.getByRole("heading", { name: "E2E summary" }) });
  await collection.getByLabel("Add an account").fill("E2E Checking");
  await collection.getByRole("button", { name: "Add", exact: true }).click();
  await expect(collection.getByRole("listitem").filter({ hasText: "E2E Checking" })).toBeVisible();

  await page.goto("/finance/budget");
  // Picking before the page hydrates changes nothing, so pick until the page follows.
  await expect(async () => {
    await page.getByLabel("Collection").selectOption({ label: "E2E summary" });
    await expect(page).toHaveURL(/collectionId=/, { timeout: 1_000 });
  }).toPass();
  await expect(page.getByRole("region", { name: "Summary" })).toContainText("Add a balance snapshot");
  await page.getByRole("link", { name: "Add a snapshot for E2E Checking" }).click();
  // `pnpm dev` compiles the account page on its first visit, which can outlast the default wait.
  await expect(page.getByRole("heading", { name: "E2E Checking" })).toBeVisible({ timeout: 20_000 });

  await page.goto("/finance/accounts");
  const account = collection.getByRole("listitem").filter({ hasText: "E2E Checking" });
  await confirmDelete(page, account.getByRole("button", { name: "Delete" }));
  await expect(account).toHaveCount(0);
  await confirmDelete(page, collection.getByRole("button", { name: "Delete" }));
  await expect(collection).toHaveCount(0);
});

test("shows assets, debt and net worth, with debt paid down, for the whole budget or one collection", async ({
  page,
}) => {
  await page.goto("/finance/net-worth");
  const totals = page.getByRole("region", { name: /Totals on/ });
  await expect(totals).toContainText("Assets");
  await expect(totals).toContainText("Estimated net worth");
  // The seed pays the card down by $482 every month.
  const debt = page.getByRole("region", { name: "Debt" });
  const card = debt.getByRole("row").filter({ hasText: "Joint Citi Card" });
  await expect(card).toContainText("Paid down $482.00");
  // Its Website is a click away, to read the balance off; an Account without one shows none.
  await expect(websiteOf(card, "card.example.com")).toHaveAttribute("href", "https://card.example.com");
  await expect(websiteOf(card, "card.example.com")).toHaveAttribute("target", "_blank");
  const mortgage = debt.getByRole("row").filter({ hasText: "Home Mortgage" });
  await expect(mortgage).toBeVisible();
  await expect(mortgage.getByRole("link", { name: /Open the website/ })).toHaveCount(0);

  await expect(async () => {
    await page.getByLabel("Collection").selectOption({ label: "Rental property" });
    await expect(page).toHaveURL(/collectionId=/, { timeout: 1_000 });
  }).toPass();
  const assets = page.getByRole("region", { name: "Assets" });
  await expect(assets).toContainText("Maple Street Rental");
  await expect(assets).not.toContainText("Wells Fargo Joint");

  await page.getByRole("navigation", { name: "Month" }).getByRole("link").first().click();
  await expect(page).toHaveURL(/month=\d{4}-\d{2}.*collectionId=/);
  await expect(page.getByRole("region", { name: "Assets" })).toContainText("Maple Street Rental");
});

test("shows investment, retirement and insurance balances as entered, totalled by type, with their changes", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Investments" }).click();
  await expect(page).toHaveURL(/\/finance\/investments$/);
  await expect(page.getByText(/aren.t live market prices/)).toBeVisible();

  // The seed adds $1,283.10 to the 401(k) every month.
  const retirement = page.getByRole("region", { name: "Retirement", exact: true });
  const fidelity = retirement.getByRole("row").filter({ hasText: "Fidelity 401(k)" });
  await expect(fidelity).toContainText("Up $1,283.10");
  await expect(fidelity).toContainText(/Entered as of/);
  await expect(page.getByRole("region", { name: "Investment", exact: true })).toContainText("Vanguard Brokerage");
  await expect(page.getByRole("region", { name: "Insurance", exact: true })).toContainText("Whole Life Policy");
  // Cash Accounts aren't in view.
  await expect(page.getByRole("main")).not.toContainText("Wells Fargo Joint");

  const totals = page.getByRole("region", { name: "Totals" });
  await expect(totals).toContainText("Retirement");
  await expect(totals).toContainText("Total");

  await fidelity.getByRole("link", { name: "Fidelity 401(k)" }).click();
  await expect(page.getByRole("heading", { name: "Fidelity 401(k)" })).toBeVisible();
});

test("shows a year's cash flow and balance movements apart, compared with the Baseline", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Year Totals" }).click();
  await expect(page).toHaveURL(/\/finance\/year-totals$/);

  // The seed's three months are a partial year, labelled with the months covered.
  await expect(page.getByRole("navigation", { name: "Year" }).locator("[aria-current=page]")).toHaveText(
    /^\d{4} \([A-Z][a-z]{2}(–[A-Z][a-z]{2})?\)$/,
  );

  const cashFlow = page.getByRole("region", { name: "Cash flow" });
  await expect(cashFlow).toContainText("Income");
  await expect(cashFlow).toContainText("Expenses");
  const income = cashFlow.getByRole("region", { name: "Income by category" });
  await expect(income.getByRole("columnheader", { name: "Planned" })).toBeVisible();
  await expect(income.getByRole("columnheader", { name: "Actual" })).toBeVisible();
  await expect(income.getByRole("row").filter({ hasText: "Salary" })).toContainText("$");
  await expect(cashFlow).not.toContainText("Net worth");

  const balances = page.getByRole("region", { name: "Balance movements" });
  await expect(balances).toContainText("Estimated net worth");
  await expect(balances.getByRole("region", { name: "By type" })).toContainText("Credit Card");
  // The seed pays the card down every month.
  await expect(
    balances.getByRole("region", { name: "By account" }).getByRole("row").filter({ hasText: "Joint Citi Card" }),
  ).toContainText("Paid down");

  // The seed's Baseline is the year before its first month: compared with, and changed from.
  await openFirstYear(page);
  await expect(cashFlow.getByRole("columnheader").filter({ hasText: "Baseline (entered by you)" })).toBeVisible();
  await expect(
    balances.getByRole("region", { name: "By account" }).getByRole("row").filter({ hasText: "Wells Fargo Joint" }),
  ).toContainText("Baseline (entered by you)");
  await expect(page.getByRole("region", { name: "Add a Baseline" })).toHaveCount(0);

  // The seed's 3 Baseline years come first in the selector. The newest is compared with the one before, and has no Categories.
  for (const nth of [0, 1, 2]) await expect(yearItems(page).nth(nth)).toHaveText(/^\d{4} \(Baseline\)$/);
  await expect(yearItems(page).nth(3)).not.toContainText("Baseline");
  await yearItems(page).nth(2).click();
  await expect(page).toHaveURL(/\?year=\d{4}$/);
  await expect(cashFlow).toContainText(
    /Income and expenses you entered for \d{4}: one total each for your whole budget\./,
  );
  await expect(cashFlow.getByRole("columnheader").filter({ hasText: "Baseline (entered by you)" })).toHaveCount(2);
  await expect(cashFlow.getByRole("region", { name: "Income by category" })).toHaveCount(0);
  await expect(balances).toContainText("Estimated net worth");
  await expect(
    balances.getByRole("region", { name: "By account" }).getByRole("columnheader", { name: "Change" }),
  ).toBeVisible();

  await yearItems(page).first().click();
  await expect(
    page.getByText(/^\d{4} is your oldest Baseline, so there’s nothing to compare it with\.$/),
  ).toBeVisible();
  await expect(cashFlow.getByRole("columnheader")).toHaveCount(0);
  await expect(
    balances.getByRole("region", { name: "By account" }).getByRole("columnheader", { name: "Change" }),
  ).toHaveCount(0);
});

test("edits, removes and adds Baseline years, and remembers dismissing the prompt to add one", async ({ page }) => {
  await page.goto("/finance/year-totals");
  await page.getByRole("link", { name: "Edit your Baselines" }).click();
  await expect(page).toHaveURL(/\/finance\/baseline$/);
  await expect(page.getByText(/Your Baselines cover \d{4}–\d{4}/)).toBeVisible();
  // The seed's 3 years are a column each, oldest first: no more can be added, and an Account left out shows no balance.
  await expect(page.getByRole("textbox", { name: /^Income for \d{4}$/ })).toHaveCount(3);
  await expect(page.getByRole("button", { name: /^Add \d{4}$/ })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: /^Whole Life Policy, \d{4}$/ }).last()).toHaveAttribute(
    "placeholder",
    "No balance",
  );

  // The newest year is the one the Budget's first year is compared with.
  await page
    .getByRole("textbox", { name: /^Income for \d{4}$/ })
    .last()
    .fill("123,456.78");
  await saveBaseline(page);
  const firstYear = Number(await openFirstYear(page));
  await expect(page.getByRole("region", { name: "Cash flow" })).toContainText("$123,456.78");

  // A Baseline that isn't the year just before the Budget leaves its first year with nothing to compare with.
  const older = String(firstYear - 3);
  await setBaselines(page, [older]);
  await page.reload();
  await expect(page.getByRole("region", { name: "Cash flow" })).not.toContainText("Baseline (entered by you)");
  const gapPrompt = page.getByRole("region", { name: `Add a ${firstYear - 1} Baseline` });
  await expect(gapPrompt).toContainText(`Your newest Baseline is ${older}, but your budget starts in ${firstYear}`);
  await gapPrompt.getByRole("link", { name: `Add ${firstYear - 1}` }).click();
  await expect(page).toHaveURL(/\/finance\/baseline$/);

  await confirmDialog(page, page.getByRole("button", { name: "Remove all years" }), "Remove all years?", "Remove");
  await expect(page.getByRole("link", { name: "Skip for now" })).toBeVisible({ timeout: 20_000 });

  await openFirstYear(page);
  await expect(page.getByRole("region", { name: "Cash flow" })).not.toContainText("Baseline (entered by you)");
  const prompt = page.getByRole("region", { name: "Add a Baseline" });
  await clickUntil(prompt.getByRole("button", { name: "Dismiss" }), () =>
    expect(prompt).toHaveCount(0, { timeout: TRY_TIMEOUT }),
  );
  await page.reload();
  await expect(page.getByRole("region", { name: "Cash flow" })).toBeVisible();
  await expect(prompt).toHaveCount(0);
  // The one dismissal hides the prompt for a missing year too.
  await setBaselines(page, [older]);
  await page.reload();
  await expect(page.getByRole("region", { name: "Cash flow" })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Add a \d{4} Baseline$/ })).toHaveCount(0);
  await setBaselines(page, []);
  await page.reload();

  // Two years, entered together: a blank balance in the newer one shows the older one's, carried forward.
  await page.getByRole("main").getByRole("link", { name: "Baseline", exact: true }).click();
  const income = page.getByRole("textbox", { name: /^Income for \d{4}$/ });
  await clickUntil(page.getByRole("button", { name: /^Add a Baseline for \d{4}$/ }), () =>
    expect(income).toHaveCount(1, { timeout: TRY_TIMEOUT }),
  );
  await page.getByRole("button", { name: /^Add \d{4}$/ }).click();
  await expect(income).toHaveCount(2);
  const expenses = page.getByRole("textbox", { name: /^Expenses for \d{4}$/ });
  const wellsFargo = page.getByRole("textbox", { name: /^Wells Fargo Joint, \d{4}$/ });
  await income.first().fill("85,000");
  await expenses.first().fill("79,000");
  await wellsFargo.first().fill("3,500");
  await income.last().fill("90,000");
  await expenses.last().fill("80,000");
  await expect(wellsFargo.last()).toHaveAttribute("placeholder", "3,500");
  await wellsFargo.last().fill("4,000");
  await saveBaseline(page);
  await expect(page.getByText(/Your Baselines cover \d{4}–\d{4}/)).toBeVisible();
});

test("marks the archived category in past months, its transactions and year totals", async ({ page }) => {
  const archived = "Magazine subscription";
  const mark = (row: Locator) => row.getByText("archived", { exact: true });

  // The seed plans it in the months before this one.
  await page.goto("/finance/budget");
  await page.getByRole("link", { name: /^← / }).click();
  await expect(mark(page.getByRole("row").filter({ hasText: archived }))).toBeVisible();

  // Still offered by the filter, marked, to find its Transactions.
  await page.goto("/finance/transactions?month=");
  await openFilters(page);
  await page.getByLabel("Category", { exact: true }).selectOption({ label: `${archived} (archived)` });
  await applyFilters(page);
  await expect(page).toHaveURL(/categoryId=/);
  const used = page.getByRole("row").filter({ hasText: "The Atlantic" });
  await expect(used.first()).toBeVisible();
  await expect(mark(used.first())).toBeVisible();

  // Its first month is always in the Budget's first year.
  await openFirstYear(page);
  const expenses = page.getByRole("region", { name: "Expenses by category" });
  await expect(mark(expenses.getByRole("row").filter({ hasText: archived }))).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("fits the dashboard and every finance page to the screen, scrolling wide tables inside their card", async ({
    page,
  }) => {
    // `pnpm dev` compiles each page on its first visit, which can outlast the default wait.
    test.slow();
    await page.goto("/finance/accounts");
    const account = page.getByRole("main").getByRole("link", { name: "Wells Fargo Joint" }).first();
    const accountPath = await account.getAttribute("href", { timeout: 20_000 });

    for (const path of [
      "/",
      "/finance/budget",
      "/finance/transactions?month=",
      "/finance/transfers?month=",
      "/finance/accounts",
      accountPath!,
      "/finance/categories",
      "/finance/due-dates",
      "/finance/net-worth",
      "/finance/investments",
      "/finance/year-totals",
      "/finance/baseline",
    ]) {
      await page.goto(path);
      await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${path} is wider than the screen`).toBeLessThanOrEqual(0);
    }
  });
});

// Last in the file: it starts next month's budget, which the flows above don't expect.
test("archives a category, leaves it out of a new month, names the later months planning one, and restores them", async ({
  page,
}) => {
  const archivedList = page.getByRole("list", { name: "Archived categories" });
  // A Category's row: an item on the Categories page, a table row on a Budget Month.
  const row = (name: string) => page.getByRole("listitem").or(page.getByRole("row")).filter({ hasText: name });

  await page.goto("/finance/categories");
  await confirmDialog(page, row("Dining out").getByRole("button", { name: "Archive" }), "Archive category?", "Archive");
  await expect(archivedList).toContainText("Dining out", { timeout: 20_000 });

  await page.goto("/finance/budget");
  const start = page.getByRole("button", { name: /^Start / });
  const nextMonth = (await start.textContent())!.replace("Start ", "");
  await clickUntil(page.getByRole("button", { name: `Start ${nextMonth}` }), () =>
    expect(page.getByLabel("Month").locator("option:checked")).toHaveText(nextMonth, { timeout: TRY_TIMEOUT }),
  );
  await expect(row("Fuel")).toBeVisible();
  // Neither in the new month's plan nor offered for it.
  await expect(row("Dining out")).toHaveCount(0);

  await page.goto("/finance/categories");
  const restore = archivedList
    .getByRole("listitem")
    .filter({ hasText: "Dining out" })
    .getByRole("button", { name: "Restore" });
  await clickUntil(restore, () => expect(archivedList).not.toContainText("Dining out", { timeout: TRY_TIMEOUT }));

  // Restoring changes no month's plan: the new month still leaves it out, but offers it again.
  await page.goto("/finance/budget");
  await page.getByLabel("Month").selectOption({ label: nextMonth });
  await expect(page.getByLabel("Month").locator("option:checked")).toHaveText(nextMonth);
  await expect(row("Dining out").getByRole("button", { name: "Add to this month" })).toBeVisible();
  await expect(row("Dining out").getByRole("button", { name: "Edit" })).toHaveCount(0);

  // Fuel is in the month just started, which comes after this one.
  await page.goto("/finance/categories");
  const confirmation = await openDialog(
    page,
    row("Fuel").getByRole("button", { name: "Archive" }),
    "Archive category?",
  );
  // A paragraph of its own, below what archiving does: the rendered text keeps the line breaks.
  expect(await confirmation.getByText(/still planned in/).innerText()).toContain(
    `\n\nIt's still planned in ${nextMonth}`,
  );
  await confirmation.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(archivedList).toContainText("Fuel");
  await archivedList.getByRole("listitem").filter({ hasText: "Fuel" }).getByRole("button", { name: "Restore" }).click();
  await expect(archivedList).not.toContainText("Fuel");
});

// After the flow above, which started next month: this starts the month after the latest, and removes it again.
test("can't remove a month with transactions, and removes an empty one back to the Budget page", async ({ page }) => {
  const monthSelect = page.getByLabel("Month");
  const blocked = /^Has \d+ transactions? dated in it\. Move or delete them to remove this month\.$/;

  // This month has the seed's Transactions dated in it.
  await page.goto("/finance/budget");
  const thisMonth = (await page.getByRole("heading", { level: 1 }).textContent())!;
  await expect(page.getByRole("button", { name: "Remove month" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Remove month" })).toHaveAccessibleDescription(blocked);
  const count = (await page.getByText(blocked).textContent())!;

  // Viewing one Collection, the count is still the whole Household's.
  await expect(async () => {
    await page.getByLabel("Collection").selectOption({ label: "Rental property" });
    await expect(page).toHaveURL(/collectionId=/, { timeout: 1_000 });
  }).toPass();
  await expect(page.getByRole("button", { name: "Remove month" })).toBeDisabled();
  await expect(page.getByText(blocked)).toHaveText(count);
  await page.goto("/finance/budget");

  const start = page.getByRole("button", { name: /^Start / });
  const emptyMonth = (await start.textContent())!.replace("Start ", "");
  await clickUntil(page.getByRole("button", { name: `Start ${emptyMonth}` }), () =>
    expect(monthSelect.locator("option:checked")).toHaveText(emptyMonth, { timeout: TRY_TIMEOUT }),
  );

  const removing = await openDialog(page, page.getByRole("button", { name: "Remove month" }), `Remove ${emptyMonth}`);
  await expect(removing).toContainText(`${emptyMonth}'s planned amounts will be deleted`);
  await expect(removing).toContainText("No transactions are affected.");
  await expect(removing).toContainText("Some categories may become deletable again.");
  await removing.getByRole("button", { name: "Remove month", exact: true }).click();
  await expect(removing).toBeHidden();
  // The Budget page sends the user on to this month.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(thisMonth);
  await expect(monthSelect.locator("option", { hasText: emptyMonth })).toHaveCount(0);
});

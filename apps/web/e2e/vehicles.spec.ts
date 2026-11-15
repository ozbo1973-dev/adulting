import { expect, test, type Page } from "@playwright/test";
import { actUntil, clickUntil, openDialog, submitUntilSent, TRY_TIMEOUT } from "./retry";

// One flow per Vehicles page action, each sending every HTTP method the page uses through Next to the API.
// Each starts signed in as the demo user (see sign-in.setup.ts), whose seeded "Work truck" has stale mileage.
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
  // Delete buttons ask first.
  page.on("dialog", (dialog) => void dialog.accept());
});

test.afterEach(() => {
  expect(broken, "API requests that failed").toEqual([]);
});

/** Opens the Vehicle named `name` from the Vehicles page. */
async function openVehicle(page: Page, name: string) {
  await page.getByRole("link", { name }).first().click();
  // `pnpm dev` compiles the vehicle page on its first visit, which can outlast the default wait.
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible({ timeout: 20_000 });
}

/** Adds a Vehicle named `name` from the Vehicles page, with nothing from the starting list, and opens it. */
async function addVehicle(page: Page, name: string) {
  await page.goto("/vehicles");
  const form = await openAddVehicle(page);
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Make").fill("Subaru");
  await form.getByLabel("Registration renewal", { exact: true }).uncheck();
  await form.getByRole("button", { name: "Add vehicle" }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole("link", { name }).first()).toBeVisible();
  await openVehicle(page, name);
}

/** Opens the Add a vehicle dialog from the Vehicles page. */
function openAddVehicle(page: Page) {
  return openDialog(page, page.getByRole("button", { name: "Add a vehicle" }), "Add a vehicle");
}

/** Opens the Add a maintenance item dialog on a Vehicle's page. */
function openAddItem(page: Page) {
  return openDialog(page, page.getByRole("button", { name: "Add maintenance item" }), "Add a maintenance item");
}

test("adds a vehicle, edits its details, archives it and unarchives it from the list", async ({ page }) => {
  await addVehicle(page, "E2E Outback");

  const edit = await openDialog(page, page.getByRole("button", { name: "Edit details" }), "Edit E2E Outback");
  await expect(edit.getByLabel("Make")).toHaveValue("Subaru");
  await edit.getByLabel("Model").fill("Outback");
  await edit.getByLabel("Year").fill("2020");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "E2E Outback" }).locator("..")).toContainText("2020 Subaru Outback");

  await page.getByRole("button", { name: "Archive E2E Outback" }).click();
  await expect(page.getByRole("status").filter({ hasText: "This vehicle is archived" })).toBeVisible();

  await page.goto("/vehicles");
  await expect(page.getByRole("list", { name: "Active vehicles" })).not.toContainText("E2E Outback");
  const archived = page.getByRole("list", { name: "Archived vehicles" });
  await clickUntil(archived.getByRole("button", { name: "Unarchive E2E Outback" }).first(), () =>
    expect(page.getByRole("list", { name: "Active vehicles" })).toContainText("E2E Outback", { timeout: TRY_TIMEOUT }),
  );
});

test("adds a vehicle with exactly the ticked items from the starting list, at the intervals chosen", async ({ page }) => {
  await page.goto("/vehicles");
  const name = "E2E Ascent";
  const form = await openAddVehicle(page);
  // Registration renewal starts ticked, so it asks for the expiry date before anything is added, and stays open.
  await form.getByLabel("Name").fill(name);
  await form.getByRole("button", { name: "Add vehicle" }).click();
  await expect(form.getByText("Registration renewal: Enter the date it next falls due")).toBeVisible();

  await form.getByLabel("Oil change", { exact: true }).check();
  await form.getByLabel("Oil change every (months)").fill("4");
  await form.getByLabel("Oil change every (miles)").fill("3,000");
  // Edited but left unticked, so it isn't added.
  await form.getByLabel("Tire rotation every (miles)").fill("9,000");
  await form.getByLabel("Current registration expires").fill("2099-03-31");
  await form.getByRole("button", { name: "Add vehicle" }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole("link", { name }).first()).toBeVisible();

  await openVehicle(page, name);
  const items = page.getByRole("list", { name: "Maintenance items" });
  await expect(items.getByRole("listitem")).toHaveCount(2);
  await expect(items.getByRole("listitem", { name: "Oil change" })).toContainText(
    "Every 4 months or 3,000 mi, from when last done",
  );
  const registration = items.getByRole("listitem", { name: "Registration renewal" });
  await expect(registration).toContainText("Every 12 months, on a fixed date");
  await expect(registration).toContainText("Next due Mar 31, 2099");
});

test("records, edits and deletes a mileage reading", async ({ page }) => {
  await addVehicle(page, "E2E Forester");
  await expect(page.getByText("No mileage yet")).toBeVisible();

  const readings = page.getByRole("table", { name: "Mileage readings" });
  const form = await openDialog(page, page.getByRole("button", { name: "Record a reading" }), "Record a mileage reading");
  await form.getByLabel("Mileage", { exact: true }).fill("12,345");
  await form.getByRole("button", { name: "Add" }).click();
  await expect(form).toHaveCount(0);
  const row = readings.getByRole("row").filter({ hasText: "12,345 mi" });
  await expect(row).toBeVisible();

  const edit = await openDialog(page, row.getByRole("button", { name: /^Edit the reading for / }), /^Edit the reading for /);
  await expect(edit.getByLabel("Mileage", { exact: true })).toHaveValue("12345");
  await edit.getByLabel("Mileage", { exact: true }).fill("12,400");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toHaveCount(0);
  const edited = readings.getByRole("row").filter({ hasText: "12,400 mi" });
  await expect(edited).toBeVisible();

  await edited.getByRole("button", { name: "Delete" }).click();
  await expect(edited).toHaveCount(0);
  await expect(page.getByText("No mileage recorded for this vehicle yet.")).toBeVisible();
});

test("updates stale mileage from the prompt", async ({ page }) => {
  await page.goto("/vehicles");
  await page.getByRole("link", { name: "Work truck" }).click();
  const prompt = page.getByRole("region", { name: /Mileage last updated \d+ days ago/ });
  await expect(prompt).toBeVisible({ timeout: 20_000 });

  const update = prompt.getByRole("button", { name: "Update mileage" });
  await actUntil(
    update,
    async () => {
      await prompt.getByLabel("Today’s mileage").fill("122,900", { timeout: TRY_TIMEOUT });
      await update.click({ timeout: TRY_TIMEOUT });
    },
    () => expect(prompt).toHaveCount(0, { timeout: TRY_TIMEOUT }),
  );
  await expect(page.getByText("122,900 mi").first()).toBeVisible();

  // Put the seeded stale mileage back, so a retried run finds the prompt again.
  await page
    .getByRole("table", { name: "Mileage readings" })
    .getByRole("row")
    .filter({ hasText: "122,900 mi" })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(prompt).toBeVisible();
});

test("adds a maintenance item, overrides its next due date, and deletes it", async ({ page }) => {
  await addVehicle(page, "E2E Impreza");
  await expect(page.getByText("Nothing to keep up with yet")).toBeVisible();

  const oilChange = page.getByRole("listitem", { name: "Oil change" });
  let form = await openAddItem(page);
  await form.getByLabel("Item", { exact: true }).fill("Oil change");
  await form.getByLabel("Every (months)").fill("6");
  await form.getByLabel("Every (miles)").fill("5,000");
  await form.getByLabel("Last done", { exact: true }).fill("2020-01-15");
  await form.getByRole("button", { name: "Add item" }).click();
  await expect(form).toHaveCount(0);
  // Six months after it was last done is long past.
  await expect(oilChange).toContainText("Overdue");
  await expect(oilChange).toContainText("Next due Jul 15, 2020");

  const edit = await openDialog(page, oilChange.getByRole("button", { name: "Edit Oil change" }), "Edit Oil change");
  await expect(edit.getByLabel("Item", { exact: true })).toHaveValue("Oil change");
  await edit.getByLabel("Next due date (optional)").fill("2099-01-01");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toHaveCount(0);
  await expect(oilChange).toContainText("Next due Jan 1, 2099 (set directly)");
  await expect(oilChange).toContainText("Not due yet");

  // A second mode, so the form's repeat choice goes through too.
  form = await openAddItem(page);
  await form.getByLabel("Item", { exact: true }).fill("Registration renewal");
  await form.getByLabel("Repeats").selectOption({ label: "On a fixed date" });
  await form.getByLabel("Every (months)").fill("12");
  await form.getByLabel("Next due date").fill("2099-03-31");
  await form.getByRole("button", { name: "Add item" }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole("listitem", { name: "Registration renewal" })).toContainText(
    "Every 12 months, on a fixed date",
  );

  await oilChange.getByRole("button", { name: "Delete" }).click();
  await expect(oilChange).toHaveCount(0);
});

test("logs a service record that completes maintenance items, edits it, deletes it and undoes a completion", async ({ page }) => {
  await addVehicle(page, "E2E Crosstrek");
  const oilChange = page.getByRole("listitem", { name: "Oil change" });
  let itemForm = await openAddItem(page);
  await itemForm.getByLabel("Item", { exact: true }).fill("Oil change");
  await itemForm.getByLabel("Every (months)").fill("6");
  await itemForm.getByLabel("Last done", { exact: true }).fill("2020-01-15");
  await itemForm.getByRole("button", { name: "Add item" }).click();
  await expect(itemForm).toHaveCount(0);
  await expect(oilChange).toContainText("Overdue");
  const recall = page.getByRole("listitem", { name: "Recall fix" });
  itemForm = await openAddItem(page);
  await itemForm.getByLabel("Item", { exact: true }).fill("Recall fix");
  await itemForm.getByLabel("Repeats").selectOption({ label: "One-time" });
  await itemForm.getByLabel("Due date").fill("2099-01-01");
  await itemForm.getByRole("button", { name: "Add item" }).click();
  await expect(itemForm).toHaveCount(0);
  await expect(recall).toContainText("Not due yet");
  await expect(page.getByText("No service records yet.")).toBeVisible();

  const form = await openDialog(
    page,
    page.getByRole("button", { name: "Log a service record", exact: true }),
    "Log a service record",
  );
  const records = page.getByRole("table", { name: "Service records" });
  await form.getByLabel("Mileage at service", { exact: true }).fill("20,000");
  await form.getByLabel("Cost (optional)", { exact: true }).fill("89.95");
  await form.getByLabel("Shop (optional)", { exact: true }).fill("Main St Auto");
  await form.getByLabel("Oil change", { exact: true }).check();
  await form.getByLabel("Recall fix", { exact: true }).check();
  await form.getByRole("button", { name: "Log service record" }).click();
  await expect(form).toHaveCount(0);
  const record = records.getByRole("row", { name: /^Service on/ });
  await expect(record).toContainText("20,000 mi");
  await expect(record).toContainText("$89.95");
  await expect(record).toContainText("Oil change, Recall fix");
  await expect(recall).toContainText("Done");
  // Done today, so it's next due six months on.
  await expect(oilChange).toContainText("Not due yet");

  const edit = await openDialog(page, record.getByRole("button", { name: /^Edit Service on/ }), /^Edit Service on/);
  await expect(edit.getByLabel("Shop (optional)", { exact: true })).toHaveValue("Main St Auto");
  await edit.getByLabel("Shop (optional)", { exact: true }).fill("Quick Lube");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toHaveCount(0);
  await expect(record).toContainText("Quick Lube");

  await record.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("No service records yet.")).toBeVisible();
  // Deleting the record leaves the items done; a one-time item's completion is undone on the item.
  await expect(oilChange).toContainText("Not due yet");
  await recall.getByRole("button", { name: "Mark not done" }).click();
  await expect(recall).toContainText("Not due yet");
});

test("schedules a maintenance item, marks the appointment done and logs the prefilled service record", async ({ page }) => {
  await addVehicle(page, "E2E Forester");
  const oilChange = page.getByRole("listitem", { name: "Oil change" });
  const itemForm = await openAddItem(page);
  await itemForm.getByLabel("Item", { exact: true }).fill("Oil change");
  await itemForm.getByLabel("Every (months)").fill("6");
  await itemForm.getByLabel("Last done", { exact: true }).fill("2020-01-15");
  await itemForm.getByRole("button", { name: "Add item" }).click();
  await expect(itemForm).toHaveCount(0);

  // "Schedule" starts an Appointment for the item and its Vehicle, today as it's overdue.
  await oilChange.getByRole("link", { name: "Schedule Oil change" }).click();
  // It lands on Appointments with the Add dialog already open and filled in for the item.
  const form = page.getByRole("dialog", { name: "Add an appointment" });
  await expect(form.getByLabel("Title", { exact: true })).toHaveValue("Oil change", { timeout: 20_000 });
  await expect(form.getByLabel("Date", { exact: true })).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  await expect(form.getByLabel("For (optional)", { exact: true }).locator("option:checked")).toHaveText(
    "E2E Forester: Oil change",
  );
  // Closing it unsaved, here by Esc, drops the draft from the URL, so Add then opens blank.
  const scheduled = page.url();
  await actUntil(form, () => page.keyboard.press("Escape"), () => expect(form).toHaveCount(0, { timeout: TRY_TIMEOUT }));
  await expect(page).not.toHaveURL(/schedule=/);
  await openDialog(page, page.getByRole("button", { name: "Add appointment", exact: true }), "Add an appointment");
  await expect(form.getByLabel("Title", { exact: true })).toHaveValue("");
  await form.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(form).toHaveCount(0);
  await page.goto(scheduled);
  await expect(form.getByLabel("Title", { exact: true })).toHaveValue("Oil change", { timeout: 20_000 });
  // Moved to a day gone by, so it's listed as past and can be logged.
  const title = "E2E Forester oil change";
  const row = page.getByRole("list", { name: "Past appointments" }).getByRole("listitem", { name: title });
  await submitUntilSent(page, "POST", "/api/v1/appointments", async () => {
    await form.getByLabel("Title", { exact: true }).fill(title, { timeout: TRY_TIMEOUT });
    await form.getByLabel("Date", { exact: true }).fill("2024-05-02", { timeout: TRY_TIMEOUT });
    await form.getByLabel("Time", { exact: true }).fill("09:00", { timeout: TRY_TIMEOUT });
    await form.getByLabel("Location (optional)", { exact: true }).fill("Main St Auto", { timeout: TRY_TIMEOUT });
    await form.getByRole("button", { name: "Add appointment" }).click({ timeout: TRY_TIMEOUT });
  });
  await expect(form).toHaveCount(0);
  await expect(row).toBeVisible();
  await expect(row).toContainText("For E2E Forester: Oil change");
  await expect(page).not.toHaveURL(/schedule=/);

  // Marking it done asks to log a Service Record; dismissing it logs nothing.
  const prompt = row.getByRole("group", { name: "Log a service record?" });
  await clickUntil(row.getByRole("button", { name: "Mark done" }), () => expect(prompt).toBeVisible({ timeout: TRY_TIMEOUT }));
  await expect(row).toContainText("Done");
  await prompt.getByRole("button", { name: "Not now" }).click();
  await expect(prompt).toHaveCount(0);
  // The way back stays on the row once the prompt is dismissed.
  await expect(row.getByRole("link", { name: "Log service record" })).toBeVisible();
  await clickUntil(row.getByRole("button", { name: "Mark not done" }), () =>
    expect(row.getByRole("button", { name: "Mark done" })).toBeVisible({ timeout: TRY_TIMEOUT }),
  );
  await clickUntil(row.getByRole("button", { name: "Mark done" }), () => expect(prompt).toBeVisible({ timeout: TRY_TIMEOUT }));

  await prompt.getByRole("link", { name: "Log service record" }).click();
  // The link opens the Add dialog already filled in from the Appointment. The modal hides the page behind it, so
  // the page itself is checked once it closes. `pnpm dev` compiles the vehicle page on its first visit.
  const recordForm = page.getByRole("dialog", { name: "Log a service record" });
  await expect(recordForm).toBeVisible({ timeout: 20_000 });
  await expect(recordForm.getByLabel("Date", { exact: true })).toHaveValue("2024-05-02");
  await expect(recordForm.getByLabel("Shop (optional)", { exact: true })).toHaveValue("Main St Auto");
  await expect(recordForm.getByLabel("Oil change", { exact: true })).toBeChecked();
  // Closing it unsaved, here by clicking outside, drops the draft from the URL, so Add then opens blank.
  const fromAppointment = page.url();
  await actUntil(
    recordForm,
    () => page.mouse.click(5, 5),
    () => expect(recordForm).toHaveCount(0, { timeout: TRY_TIMEOUT }),
  );
  await expect(page).not.toHaveURL(/fromAppointment=/);
  await openDialog(page, page.getByRole("button", { name: "Log a service record", exact: true }), "Log a service record");
  await expect(recordForm.getByLabel("Shop (optional)", { exact: true })).toHaveValue("");
  await expect(recordForm.getByLabel("Oil change", { exact: true })).not.toBeChecked();
  await recordForm.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(recordForm).toHaveCount(0);
  await page.goto(fromAppointment);
  await expect(recordForm.getByLabel("Date", { exact: true })).toHaveValue("2024-05-02", { timeout: 20_000 });

  const record = page.getByRole("table", { name: "Service records" }).getByRole("row", { name: /^Service on/ });
  await submitUntilSent(page, "POST", "/api/v1/service-records", async () => {
    await recordForm.getByLabel("Mileage at service", { exact: true }).fill("61,000", { timeout: TRY_TIMEOUT });
    await recordForm.getByRole("button", { name: "Log service record" }).click({ timeout: TRY_TIMEOUT });
  });
  await expect(recordForm).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "E2E Forester", level: 1 })).toBeVisible();
  await expect(record).toBeVisible();
  await expect(record).toContainText("May 2, 2024");
  await expect(record).toContainText("Oil change");
  await expect(record).toContainText("Main St Auto");
  await expect(page).not.toHaveURL(/fromAppointment=/);
  // The record completes the item: it's next due six months on from the service.
  await expect(oilChange).toContainText("Next due Nov 2, 2024");
});

test("shows the demo user's service history", async ({ page }) => {
  await page.goto("/vehicles");
  await page.getByRole("link", { name: "Blue Civic" }).click();
  const records = page.getByRole("table", { name: "Service records" });
  await expect(records).toBeVisible({ timeout: 20_000 });

  await expect(records.getByRole("row").filter({ hasText: "Oil change, Tire rotation" })).toBeVisible();
  await expect(records.getByRole("row").filter({ hasText: "No maintenance items completed" })).toBeVisible();
});

test("shows the demo user's Due Soon and Overdue items", async ({ page }) => {
  await page.goto("/vehicles");
  await page.getByRole("link", { name: "Work truck" }).click();
  const items = page.getByRole("list", { name: "Maintenance items" });
  await expect(items).toBeVisible({ timeout: 20_000 });

  await expect(items.getByRole("listitem", { name: "Registration renewal" })).toContainText("Overdue");
  await expect(items.getByRole("listitem", { name: "Cabin air filter" })).toContainText("Due soon");
  // Shown as Badges: Overdue destructive and Due Soon a warning, as on Reminders.
  await expect(
    items.getByRole("listitem", { name: "Registration renewal" }).getByText("Overdue", { exact: true }),
  ).toHaveAttribute("data-variant", "destructive");
  await expect(
    items.getByRole("listitem", { name: "Cabin air filter" }).getByText("Due soon", { exact: true }),
  ).toHaveAttribute("data-variant", "warning");
});

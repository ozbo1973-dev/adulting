import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { clickUntil, openDialog, TRY_TIMEOUT } from "./retry";

// One flow per Appointments page action, each sending every request the page makes through Next to the API.
// Each starts signed in as the demo user (see sign-in.setup.ts), who is in Denver and has seeded Appointments.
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

/** Opens the Appointments page; `pnpm dev` compiles it on its first visit, which can outlast the default wait. */
async function openAppointments(page: import("@playwright/test").Page) {
  await page.goto("/appointments");
  await expect(page.getByRole("heading", { name: "Appointments", level: 1 })).toBeVisible({ timeout: 20_000 });
}

test("shows the demo user's upcoming and past appointments", async ({ page }) => {
  await openAppointments(page);

  const upcoming = page.getByRole("list", { name: "Upcoming appointments" });
  await expect(upcoming.getByRole("listitem", { name: "Oil change" })).toContainText("For Blue Civic: Oil change");
  await expect(upcoming.getByRole("listitem", { name: "Oil change" })).toContainText(
    "Reminders: 1 day before, 2 hours before",
  );
  await expect(upcoming.getByRole("listitem", { name: "Tire quote" })).toContainText("Cancelled");
  await expect(page.getByRole("list", { name: "Past appointments" }).getByRole("listitem", { name: "Brake inspection" }))
    .toContainText("For Work truck");
});

test("adds an appointment for a maintenance item, edits it, cancels and restores it, and deletes it", async ({ page }) => {
  await openAppointments(page);
  const title = "E2E tire rotation";
  // The Add button opens the form in a dialog; one that's open is hydrated, so its submit sends.
  const form = await openDialog(
    page,
    page.getByRole("button", { name: "Add appointment", exact: true }),
    "Add an appointment",
  );
  const row = page.getByRole("list", { name: "Upcoming appointments" }).getByRole("listitem", { name: title });
  await form.getByLabel("Title", { exact: true }).fill(title);
  await form.getByLabel("Date", { exact: true }).fill("2099-03-14");
  await form.getByLabel("Time", { exact: true }).fill("14:45");
  await form.getByLabel("Location (optional)", { exact: true }).fill("Discount Tire");
  await form.getByLabel("For (optional)", { exact: true }).selectOption({ label: "Blue Civic: Tire rotation" });
  // Starts with the defaults, 1 day and 2 hours before; this one swaps 2 hours for 1 week.
  await form.getByLabel("2 hours before", { exact: true }).uncheck();
  await form.getByLabel("1 week before", { exact: true }).check();
  await form.getByRole("button", { name: "Add appointment" }).click();
  // A successful add closes the dialog.
  await expect(form).toHaveCount(0);
  await expect(row).toBeVisible();
  await expect(row).toContainText("Sat, Mar 14, 2099, 2:45 PM");
  await expect(row).toContainText("For Blue Civic: Tire rotation");
  await expect(row).toContainText("Reminders: 1 week before, 1 day before");

  // Edit opens the row's fields in a dialog, prefilled; the row itself doesn't become a form.
  const edit = await openDialog(page, row.getByRole("button", { name: `Edit ${title}` }), `Edit ${title}`);
  await expect(edit.getByLabel("Time", { exact: true })).toHaveValue("14:45");
  await edit.getByLabel("Time", { exact: true }).fill("08:15");
  await edit.getByLabel("1 week before", { exact: true }).uncheck();
  await edit.getByLabel("1 day before", { exact: true }).uncheck();
  await edit.getByLabel("For (optional)", { exact: true }).selectOption({ label: "Work truck" });
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toHaveCount(0);
  await expect(row).toContainText("Sat, Mar 14, 2099, 8:15 AM");
  await expect(row).toContainText("For Work truck");
  await expect(row).toContainText("No reminders");

  await clickUntil(row.getByRole("button", { name: "Cancel appointment" }), () =>
    expect(row).toContainText("Cancelled", { timeout: TRY_TIMEOUT }),
  );
  await clickUntil(row.getByRole("button", { name: "Restore" }), () =>
    expect(row).not.toContainText("Cancelled", { timeout: TRY_TIMEOUT }),
  );

  await row.getByRole("button", { name: "Delete" }).click();
  await expect(row).toHaveCount(0);
});

test("downloads an appointment as an .ics file timed in UTC", async ({ page }) => {
  await openAppointments(page);
  const row = page.getByRole("list", { name: "Upcoming appointments" }).getByRole("listitem", { name: "Dentist cleaning" });

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    row.getByRole("link", { name: "Download .ics" }).click(),
  ]);

  expect(download.suggestedFilename()).toBe("dentist-cleaning.ics");
  const ics = await readFile(await download.path(), "utf8");
  expect(ics).toContain("SUMMARY:Dentist cleaning\r\n");
  expect(ics).toContain("LOCATION:Elm Street Dental\r\n");
  // 15:00 in Denver is 21:00 or 22:00 UTC, by the time of year the seed puts it at.
  expect(ics).toMatch(/\r\nDTSTART:\d{8}T2[12]0000Z\r\n/);
});

// Google Calendar and Outlook calendars are switched off unless GOOGLE_CALENDAR_ENABLED or OUTLOOK_CALENDAR_ENABLED
// is set, as in CI, and the demo user has no calendar connected, since a consent screen can't be driven from a test:
// the form offers no "Add to calendar", and no Appointment shows a calendar status to retry. The API tests cover
// syncing against fake Google and Microsoft APIs; this checks the page and that Next routes the retry to the API.
test("offers no calendar without a connected one, and routes a calendar retry", async ({ page, baseURL }) => {
  await openAppointments(page);
  const form = await openDialog(
    page,
    page.getByRole("button", { name: "Add appointment", exact: true }),
    "Add an appointment",
  );
  await expect(form.getByLabel("Title", { exact: true })).toBeVisible();
  await expect(form.getByLabel("Add to calendar", { exact: true })).toHaveCount(0);
  // Cancel closes it without adding anything.
  await form.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(form).toHaveCount(0);

  const row = page.getByRole("list", { name: "Upcoming appointments" }).getByRole("listitem", { name: "Dentist cleaning" });
  const id = (await row.getAttribute("id"))?.replace(/^appointment-/, "");
  const res = await page.request.post(`/api/v1/appointments/${id}/calendar/retry`, { headers: { origin: baseURL ?? "" } });

  // 404 while switched off; switched on, an Appointment on no calendar has nothing to retry.
  expect([200, 404]).toContain(res.status());
});

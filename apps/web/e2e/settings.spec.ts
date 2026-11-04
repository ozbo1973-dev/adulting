import { expect, test, type Page } from "@playwright/test";

// The Settings page's preferences form, sending its PATCH through Next to the API. Starts signed in as the
// demo user (see sign-in.setup.ts); the global setup reseeds them each run.
test("saves the due-soon window, the reminder settings and whether reminders are emailed", async ({ page }) => {
  await page.goto("/settings");
  const days = page.getByLabel("Days before the due date");
  // `pnpm dev` compiles the settings page on its first visit, which can outlast the default wait.
  await expect(days).toHaveValue("30", { timeout: 20_000 });

  // Widened, not narrowed, so the seeded items the vehicles flows look for stay Due Soon.
  // A save before hydration reloads the page instead, so it's retried until it reports.
  await expect(async () => {
    await days.fill("45");
    await page.getByLabel("Miles before the due mileage").fill("750");
    await page.getByLabel("2 hours before").uncheck();
    await page.getByLabel("30 minutes before").check();
    await page.getByLabel("Email appointment reminders too").uncheck();
    await page.getByLabel("Send maintenance and due date reminders at").fill("07:30");
    await page.getByLabel("Email maintenance reminders too").uncheck();
    await page.getByLabel("Email due date reminders too").uncheck();
    await page.getByRole("button", { name: "Save preferences" }).click();
    await expect(page.getByText("Preferences saved.")).toBeVisible({ timeout: 2_000 });
  }).toPass();

  await page.reload();
  await expect(page.getByLabel("Days before the due date")).toHaveValue("45");
  await expect(page.getByLabel("Miles before the due mileage")).toHaveValue("750");
  await expect(page.getByLabel("1 day before")).toBeChecked();
  await expect(page.getByLabel("2 hours before")).not.toBeChecked();
  await expect(page.getByLabel("30 minutes before")).toBeChecked();
  await expect(page.getByLabel("Email appointment reminders too")).not.toBeChecked();
  await expect(page.getByLabel("Send maintenance and due date reminders at")).toHaveValue("07:30");
  await expect(page.getByLabel("Email maintenance reminders too")).not.toBeChecked();
  await expect(page.getByLabel("Email due date reminders too")).not.toBeChecked();
});

// The form checks its input before sending it, so to reach the API's own check the PATCH is rewritten on its way
// out with a time zone Intl doesn't know. The API refuses the whole update, so nothing is saved, and the form
// shows the API's message rather than a generic one.
test("shows the API's message when it refuses a preferences update", async ({ page }) => {
  await page.route(/\/api\/v1\/preferences\/?$/, async (route) => {
    const request = route.request();
    if (request.method() !== "PATCH") return route.continue();
    const body = request.postDataJSON() as Record<string, unknown>;
    await route.continue({ postData: JSON.stringify({ ...body, timeZone: "Not/A_Time_Zone" }) });
  });

  await page.goto("/settings");
  await expect(page.getByLabel("Days before the due date")).toBeVisible({ timeout: 20_000 });

  // A save before hydration reloads the page instead, so it's retried until it reports.
  await expect(async () => {
    await page.getByRole("button", { name: "Save preferences" }).click();
    await expect(page.getByText("Choose a valid time zone")).toBeVisible({ timeout: 2_000 });
  }).toPass();
  await expect(page.getByText("Preferences saved.")).toBeHidden();
});

/**
 * The Calendars section of Settings, and its Connect button for `provider`; null when that provider's calendars are
 * switched off, after checking Settings says calendars are coming soon if every provider's are.
 */
async function calendarConnect(page: Page, provider: "Google Calendar" | "Outlook calendar") {
  await page.goto("/settings");
  const calendars = page.getByRole("region", { name: "Calendars" });
  await expect(calendars).toBeVisible({ timeout: 20_000 });

  const connect = calendars.getByRole("button", { name: new RegExp(`^Connect (another )?${provider}$`) });
  if (await connect.isVisible()) return connect;
  if (!(await calendars.getByRole("button", { name: /^Connect / }).count())) {
    await expect(calendars.getByText("Google Calendar and Outlook calendars are coming soon")).toBeVisible();
  }
  return null;
}

// Google Calendar is switched off unless GOOGLE_CALENDAR_ENABLED is set, as in CI: Settings says it's coming
// soon. Switched on (a local `pnpm dev` may be), Connect sends the user to Google for the calendar scopes;
// the request is stopped there, since Google's consent screen can't be driven from a test.
test("shows Google Calendar as coming soon, or connects it when switched on", async ({ page }) => {
  const connect = await calendarConnect(page, "Google Calendar");
  if (!connect) return;

  let googleUrl: URL | undefined;
  await page.route("https://accounts.google.com/**", async (route) => {
    googleUrl = new URL(route.request().url());
    await route.fulfill({ body: "Google consent screen" });
  });
  await expect(async () => {
    await connect.click();
    await page.waitForURL(/accounts\.google\.com/, { timeout: 2_000 });
  }).toPass();

  expect(googleUrl?.searchParams.get("scope")).toContain("https://www.googleapis.com/auth/calendar.events.owned");
  expect(googleUrl?.searchParams.get("access_type")).toBe("offline");
  expect(googleUrl?.searchParams.get("prompt")).toBe("consent");
});

// Outlook calendars likewise, behind OUTLOOK_CALENDAR_ENABLED: Connect sends the user to Microsoft for calendar
// access, letting them pick which personal account; the request is stopped at Microsoft's sign-in page.
test("shows Outlook calendars as coming soon, or connects one when switched on", async ({ page }) => {
  const connect = await calendarConnect(page, "Outlook calendar");
  if (!connect) return;

  let microsoftUrl: URL | undefined;
  await page.route("https://login.microsoftonline.com/**", async (route) => {
    microsoftUrl = new URL(route.request().url());
    await route.fulfill({ body: "Microsoft sign-in" });
  });
  await expect(async () => {
    await connect.click();
    await page.waitForURL(/login\.microsoftonline\.com/, { timeout: 2_000 });
  }).toPass();

  expect(microsoftUrl?.searchParams.get("scope")?.split(" ")).toEqual(
    expect.arrayContaining(["Calendars.ReadWrite", "offline_access"]),
  );
  expect(microsoftUrl?.searchParams.get("prompt")).toBe("select_account");
});

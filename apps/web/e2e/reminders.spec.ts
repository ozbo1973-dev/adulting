import { expect, test, type Page } from "@playwright/test";
import { clickUntil, TRY_TIMEOUT } from "./retry";

// The Reminders page's actions, each sending its request through Next to the API. Starts signed in as the demo user
// (see sign-in.setup.ts), whom the seed gives a read Reminder for a brake inspection, an unread one for an eye exam,
// and read ones for their Maintenance Items due.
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

/** Opens the Reminders page; `pnpm dev` compiles it on its first visit, which can outlast the default wait. */
async function openReminders(page: Page) {
  await page.goto("/reminders");
  await expect(page.getByRole("heading", { name: "Reminders", level: 1 })).toBeVisible({ timeout: 20_000 });
}

test("the sidebar links to the Reminders inbox with its unread count", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Reminders (1 unread)" }).click({ timeout: 20_000 });

  await expect(page.getByRole("heading", { name: "Reminders", level: 1 })).toBeVisible({ timeout: 20_000 });
  const inbox = page.getByRole("list", { name: "Reminders" });
  await expect(inbox.getByRole("listitem", { name: "Eye exam" })).toContainText("Unread");
  await expect(inbox.getByRole("listitem", { name: "Eye exam" })).toContainText("at Clear View Optometry");
  await expect(inbox.getByRole("listitem", { name: "Brake inspection" })).not.toContainText("Unread");
});

test("shows a Due Date's Reminder as Due Soon, with the Due Dates page's Badge", async ({ page }) => {
  await openReminders(page);
  const inbox = page.getByRole("list", { name: "Reminders" });

  await expect(
    inbox.getByRole("listitem", { name: "Joint Citi Card payment is due" }).getByText("Due soon", { exact: true }),
  ).toHaveAttribute("data-variant", "warning");
});

test("shows a Due Date's Overdue Reminder for the date it passed unpaid", async ({ page }) => {
  await openReminders(page);
  const inbox = page.getByRole("list", { name: "Reminders" });

  // Its Badge isn't asserted: finance.spec.ts marks the seed's Water bill date paid, and undoes it, in the same run.
  await expect(inbox.getByRole("listitem", { name: "Water bill is overdue" })).toContainText(/Due \w+ \d+, \d{4} · \$68\.00/);
});

test("shows a Maintenance Item's Reminder as Due Soon or Overdue, with the Vehicle page's Badges", async ({ page }) => {
  await openReminders(page);
  const inbox = page.getByRole("list", { name: "Reminders" });

  await expect(
    inbox.getByRole("listitem", { name: "Registration renewal is overdue" }).getByText("Overdue", { exact: true }),
  ).toHaveAttribute("data-variant", "destructive");
  await expect(
    inbox.getByRole("listitem", { name: "Cabin air filter is due soon" }).getByText("Due soon", { exact: true }),
  ).toHaveAttribute("data-variant", "warning");
  await expect(inbox.getByRole("listitem", { name: "Eye exam" }).getByText(/^(Overdue|Due soon)$/)).toHaveCount(0);
});

test("marks a Reminder read and unread, then marks them all read", async ({ page }) => {
  await openReminders(page);
  const eyeExam = page.getByRole("list", { name: "Reminders" }).getByRole("listitem", { name: "Eye exam" });
  const brakes = page.getByRole("list", { name: "Reminders" }).getByRole("listitem", { name: "Brake inspection" });

  // A click before hydration does nothing, so each is retried until it takes.
  await clickUntil(eyeExam.getByRole("button", { name: "Mark read" }), () =>
    expect(eyeExam).not.toContainText("Unread", { timeout: TRY_TIMEOUT }),
  );
  await expect(page.getByText("All read.")).toBeVisible();

  await clickUntil(brakes.getByRole("button", { name: "Mark unread" }), () =>
    expect(brakes).toContainText("Unread", { timeout: TRY_TIMEOUT }),
  );
  await expect(page.getByRole("main").getByText("1 unread")).toBeVisible();

  await clickUntil(page.getByRole("button", { name: "Mark all read" }), () =>
    expect(page.getByText("All read.")).toBeVisible({ timeout: TRY_TIMEOUT }),
  );
  await expect(brakes).not.toContainText("Unread");

  await page.goto("/");
  await expect(page.getByRole("link", { name: "Reminders", exact: true })).toBeVisible({ timeout: 20_000 });
});

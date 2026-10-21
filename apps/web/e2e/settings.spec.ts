import { expect, test } from "@playwright/test";

// The Settings page's preferences form, sending its PATCH through Next to the API. Starts signed in as the
// demo user (see sign-in.setup.ts); the global setup reseeds them each run.
test("saves the due-soon window", async ({ page }) => {
  await page.goto("/settings");
  const days = page.getByLabel("Days before the due date");
  // `pnpm dev` compiles the settings page on its first visit, which can outlast the default wait.
  await expect(days).toHaveValue("30", { timeout: 20_000 });

  // Widened, not narrowed, so the seeded items the vehicles flows look for stay Due Soon.
  // A save before hydration reloads the page instead, so it's retried until it reports.
  await expect(async () => {
    await days.fill("45");
    await page.getByLabel("Miles before the due mileage").fill("750");
    await page.getByRole("button", { name: "Save preferences" }).click();
    await expect(page.getByText("Preferences saved.")).toBeVisible({ timeout: 2_000 });
  }).toPass();

  await page.reload();
  await expect(page.getByLabel("Days before the due date")).toHaveValue("45");
  await expect(page.getByLabel("Miles before the due mileage")).toHaveValue("750");
});

import { expect, test } from "@playwright/test";
import { signInAsAdministrator, signInAsUser } from "./people";
import { openDialog, submitUntilSent, TRY_TIMEOUT } from "./retry";
import { createUser } from "./server";

// The admin area's Feedback page: everything users sent, newest first, filterable by status and kind. Other runs send
// Feedback to the same database, so the New count isn't checked exactly, and this run's Feedback is found by a stamp.
test.describe.configure({ timeout: 120_000 });

const stamp = Date.now();
const sender = { name: `Fern ${stamp}`, email: `fern-${stamp}@adulting.local` };
const firstLine = `Sorting vehicles ${stamp}`;
const message = `${firstLine}\nby name would help.`;

test("an Administrator reads Feedback from the nav, with its sender, and filters it", async ({ browser }) => {
  await createUser(sender.name, sender.email);
  const user = await signInAsUser(browser, sender.email);
  try {
    await user.goto("/vehicles");
    await expect(user.getByRole("heading", { name: "Vehicles", level: 1 })).toBeVisible({ timeout: 20_000 });
    const nav = user.getByRole("navigation", { name: "Main" });
    const dialog = await openDialog(user, nav.getByRole("button", { name: "Send feedback" }), "Send feedback");
    await dialog.getByLabel("Kind").selectOption("Idea");
    await dialog.getByLabel("Message").fill(message);
    await submitUntilSent(user, "POST", "/api/v1/feedback", () =>
      dialog.getByRole("button", { name: "Send" }).click({ timeout: TRY_TIMEOUT }),
    );
    await expect(dialog).toBeHidden();
  } finally {
    await user.context().close();
  }

  const { page } = await signInAsAdministrator(
    browser,
    "Ada Feedback",
    `administrator-feedback-${stamp}@adulting.local`,
  );
  try {
    // At least this run's Feedback is New, so the link carries a count.
    const link = page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: /^Feedback \(\d+ new\)/ });
    await link.click();
    const list = page.getByRole("list", { name: "Feedback" });
    await expect(list).toBeVisible({ timeout: 20_000 });
    const item = list.getByRole("listitem").filter({ hasText: firstLine });
    await expect(item).toContainText("Idea");
    await expect(item).toContainText("New");
    await expect(item).toContainText(`${sender.name} <${sender.email}>`);
    await expect(item.getByRole("link", { name: `${sender.name}'s Household` })).toBeVisible();
    await expect(item).toContainText("/vehicles");
    // Its line break is kept.
    expect(await item.getByText(firstLine).innerText()).toBe(message);

    // The filters are a plain GET form: before hydration it still submits.
    await expect(async () => {
      await page.getByLabel("Status").selectOption("New");
      await page.getByLabel("Kind").selectOption("Idea");
      await page.getByRole("button", { name: "Filter" }).click({ timeout: TRY_TIMEOUT });
      await expect(page).toHaveURL(/status=new&kind=idea/, { timeout: TRY_TIMEOUT });
    }).toPass();
    await expect(item).toBeVisible();

    await page.getByLabel("Kind").selectOption("Bug");
    await page.getByRole("button", { name: "Filter" }).click();
    await expect(page).toHaveURL(/status=new&kind=bug/, { timeout: 20_000 });
    await expect(item).toHaveCount(0);

    await page.getByRole("link", { name: "All Feedback" }).click();
    await expect(page).toHaveURL(/\/admin\/feedback$/, { timeout: 20_000 });
    await expect(item).toBeVisible();
  } finally {
    await page.context().close();
  }
});

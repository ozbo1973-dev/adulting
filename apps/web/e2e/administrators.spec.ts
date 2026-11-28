import { expect, test } from "@playwright/test";
import { signInAsAdministrator } from "./people";
import { openDialog } from "./retry";

// The admin area's Administrators page: Add Administrator, Reset 2FA for another one, and Remove. Every Administrator
// here is made for the run.
test.describe.configure({ timeout: 120_000 });

const stamp = Date.now();
const ada = { name: `Ada ${stamp}`, email: `ada-${stamp}@adulting.local` };
const grace = { name: `Grace ${stamp}`, email: `grace-${stamp}@adulting.local` };
const added = { name: `Hedy ${stamp}`, email: `hedy-${stamp}@adulting.local` };

test("an Administrator adds one, resets another's 2FA, and removes one", async ({ browser }) => {
  const { page } = await signInAsAdministrator(browser, ada.name, ada.email);
  const { page: gracesPage } = await signInAsAdministrator(browser, grace.name, grace.email);
  try {
    await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Administrators" }).click();
    const administrators = page.getByRole("table", { name: "Administrators" });
    const row = (email: string) => administrators.getByRole("row").filter({ hasText: email });
    await expect(row(ada.email)).toContainText("Set up", { timeout: 20_000 });
    // Nobody resets their own 2FA.
    await expect(row(ada.email).getByRole("button", { name: `Reset ${ada.name}'s 2FA` })).toHaveCount(0);

    // Add: they're emailed to choose a password, and haven't set up TOTP yet.
    const add = await openDialog(page, page.getByRole("button", { name: "Add Administrator" }), "Add Administrator");
    await add.getByLabel("Name").fill(added.name);
    await add.getByLabel("Email").fill(added.email);
    await add.getByRole("button", { name: "Add", exact: true }).click();
    await expect(add).toBeHidden({ timeout: 20_000 });
    await expect(row(added.email)).toContainText("Not set up yet", { timeout: 20_000 });

    // Reset 2FA: Grace is signed out, and sets TOTP up again at her next sign-in.
    const reset = await openDialog(page, row(grace.email).getByRole("button", { name: `Reset ${grace.name}'s 2FA` }), `Reset ${grace.name}'s 2FA`);
    await reset.getByRole("button", { name: "Reset 2FA" }).click();
    await expect(reset).toBeHidden({ timeout: 20_000 });
    await expect(row(grace.email)).toContainText("Not set up yet", { timeout: 20_000 });
    await gracesPage.reload();
    await expect(gracesPage).toHaveURL("/sign-in", { timeout: 20_000 });

    // Remove, confirmed by typing their email: they're gone from the list.
    const remove = await openDialog(page, row(added.email).getByRole("button", { name: `Remove ${added.name}` }), `Remove ${added.name}`);
    await remove.getByLabel(/to confirm$/).fill(added.email);
    await remove.getByRole("button", { name: "Remove Administrator" }).click();
    await expect(remove).toBeHidden({ timeout: 20_000 });
    await expect(row(added.email)).toHaveCount(0, { timeout: 20_000 });
    await expect(row(grace.email)).toBeVisible();
  } finally {
    await gracesPage.context().close();
    await page.context().close();
  }
});

import { expect, test } from "@playwright/test";
import { signInAsAdministrator } from "./people";
import { openDialog } from "./retry";

// The admin area's Action log: what Administrators did, newest first. The Administrators are made for the run.
test.describe.configure({ timeout: 90_000 });

const stamp = Date.now();
const ada = { name: `Ada ${stamp}`, email: `ada-log-${stamp}@adulting.local` };
const first = { name: `Ida ${stamp}`, email: `ida-${stamp}@adulting.local` };
const second = { name: `Joan ${stamp}`, email: `joan-${stamp}@adulting.local` };

test("lists who did what, to whom and when, newest first", async ({ browser }) => {
  const { page } = await signInAsAdministrator(browser, ada.name, ada.email);
  try {
    await page.goto("/admin/administrators");
    for (const administrator of [first, second]) {
      const add = await openDialog(page, page.getByRole("button", { name: "Add Administrator" }), "Add Administrator");
      await add.getByLabel("Name").fill(administrator.name);
      await add.getByLabel("Email").fill(administrator.email);
      await add.getByRole("button", { name: "Add", exact: true }).click();
      await expect(add).toBeHidden({ timeout: 20_000 });
    }

    await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Action log" }).click();
    const entries = page.getByRole("table", { name: "Action log" }).getByRole("row");
    // The header, then the newest: the second added, then the first.
    await expect(entries.nth(1)).toContainText(second.email, { timeout: 20_000 });
    await expect(entries.nth(1)).toContainText("Added an Administrator");
    await expect(entries.nth(1)).toContainText(ada.email);
    await expect(entries.nth(2)).toContainText(first.email);
  } finally {
    await page.context().close();
  }
});

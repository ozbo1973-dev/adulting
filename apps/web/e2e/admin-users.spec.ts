import { expect, test } from "@playwright/test";
import { signInAsAdministrator } from "./people";
import { TRY_TIMEOUT } from "./retry";
import { createUser, joinHousehold } from "./server";

// The admin area's Users list: everyone, with their Household and role, searchable by name or email. The users are
// made for the run, with a stamp in their names to search by.
test.describe.configure({ timeout: 90_000 });

const stamp = Date.now();
const owner = { name: `Olive ${stamp}`, email: `olive-${stamp}@adulting.local` };
const partner = { name: `Parker ${stamp}`, email: `parker-${stamp}@adulting.local` };

test("an Administrator lists users, searches them, and opens a Household from the list", async ({ browser }) => {
  await createUser(owner.name, owner.email);
  await createUser(partner.name, partner.email);
  await joinHousehold(owner.email, partner.email);
  const { page } = await signInAsAdministrator(browser, "Ada Users", `administrator-users-${stamp}@adulting.local`);
  try {
    await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Users" }).click();
    const users = page.getByRole("table", { name: "Users" });
    await expect(users).toBeVisible({ timeout: 20_000 });
    await expect(users.getByRole("row").filter({ hasText: "demo@adulting.local" })).toBeVisible();

    // A search is a plain GET form: before hydration it still submits.
    await expect(async () => {
      await page.getByLabel("Search by name or email").fill(String(stamp));
      await page.getByRole("button", { name: "Search" }).click({ timeout: TRY_TIMEOUT });
      await expect(page).toHaveURL(new RegExp(`search=${stamp}`), { timeout: TRY_TIMEOUT });
    }).toPass();
    await expect(users.getByRole("row")).toHaveCount(3);
    const olive = users.getByRole("row").filter({ hasText: owner.email });
    await expect(olive).toContainText(`${owner.name}'s Household`);
    await expect(olive).toContainText("Owner");
    await expect(users.getByRole("row").filter({ hasText: partner.email })).toContainText("Partner");

    // By email, in any case.
    await page.getByLabel("Search by name or email").fill(partner.email.toUpperCase());
    await page.getByRole("button", { name: "Search" }).click();
    await expect(users.getByRole("row").filter({ hasText: owner.email })).toHaveCount(0, { timeout: 20_000 });
    await expect(users.getByRole("row").filter({ hasText: partner.email })).toBeVisible();

    await page.getByLabel("Search by name or email").fill(`nobody-${stamp}`);
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.getByText(`No user's name or email contains “nobody-${stamp}”.`)).toBeVisible({
      timeout: 20_000,
    });

    await page.getByRole("link", { name: "Everyone" }).click();
    await expect(users.getByRole("row").filter({ hasText: "demo@adulting.local" })).toBeVisible({ timeout: 20_000 });

    await page.getByLabel("Search by name or email").fill(owner.email);
    await page.getByRole("button", { name: "Search" }).click();
    await users
      .getByRole("row")
      .filter({ hasText: owner.email })
      .getByRole("link", { name: `${owner.name}'s Household` })
      .click();
    await expect(page.getByRole("heading", { name: `${owner.name}'s Household` })).toBeVisible({ timeout: 20_000 });
  } finally {
    await page.context().close();
  }
});

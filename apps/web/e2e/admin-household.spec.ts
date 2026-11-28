import { expect, test, type Page } from "@playwright/test";
import { signInAsAdministrator } from "./people";
import { openDialog } from "./retry";
import { createUser, joinHousehold } from "./server";

// The admin area's Household page: Make Owner, Delete user and Delete Household, each confirmed by typing. The
// Household and its people are made for the run, so deleting them touches no one else.
test.describe.configure({ timeout: 120_000 });

const stamp = Date.now();
const avery = { name: `Avery ${stamp}`, email: `avery-${stamp}@adulting.local` };
const blake = { name: `Blake ${stamp}`, email: `blake-${stamp}@adulting.local` };
const casey = { name: `Casey ${stamp}`, email: `casey-${stamp}@adulting.local` };

/** Finds `email` in the Users list and opens their Household's page from it. */
async function openHouseholdOf(page: Page, email: string, householdName: string) {
  await page.goto(`/admin/users?search=${encodeURIComponent(email)}`);
  await page.getByRole("table", { name: "Users" }).getByRole("link", { name: householdName }).click({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: householdName })).toBeVisible({ timeout: 20_000 });
}

/** Opens the confirm dialog `title` with `trigger`, types `expected` into it, and confirms with `confirmLabel`. */
async function confirmByTyping(page: Page, trigger: string, title: string, expected: string, confirmLabel: string) {
  const dialog = await openDialog(page, page.getByRole("button", { name: trigger, exact: true }), title);
  await dialog.getByLabel(/to confirm$/).fill(expected);
  await dialog.getByRole("button", { name: confirmLabel }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
}

test("an Administrator makes a Partner the Owner, deletes a user, then deletes the Household", async ({ browser }) => {
  for (const person of [avery, blake, casey]) await createUser(person.name, person.email);
  await joinHousehold(avery.email, blake.email);
  await joinHousehold(avery.email, casey.email);
  const { page } = await signInAsAdministrator(browser, "Ada Households", `administrator-households-${stamp}@adulting.local`);
  try {
    await openHouseholdOf(page, avery.email, `${avery.name}'s Household`);
    const people = page.getByRole("table", { name: "People" });
    const row = (email: string) => people.getByRole("row").filter({ hasText: email });
    await expect(row(avery.email)).toContainText("Owner");

    // Make Owner: Blake runs it now, and Avery stays as a Partner.
    await confirmByTyping(page, `Make ${blake.name} the Owner`, `Make ${blake.name} the Owner`, blake.email, "Make Owner");
    await expect(page.getByRole("heading", { name: `${blake.name}'s Household` })).toBeVisible({ timeout: 20_000 });
    await expect(row(blake.email)).toContainText("Owner");
    await expect(row(avery.email)).toContainText("Partner");

    // Delete user: a Partner goes, and the Household carries on. The email is copied and pasted rather than typed.
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const dialog = await openDialog(page, page.getByRole("button", { name: `Delete ${casey.name}`, exact: true }), `Delete ${casey.name}`);
    await dialog.getByRole("button", { name: `Copy ${casey.name}'s email` }).click();
    await expect(dialog.getByText("Copied", { exact: true })).toBeVisible();
    const field = dialog.getByLabel(/to confirm$/);
    await field.focus();
    await page.keyboard.press("ControlOrMeta+V");
    await expect(field).toHaveValue(casey.email);
    await expect(dialog.getByRole("button", { name: "Delete user" })).toBeEnabled();
    await dialog.getByRole("button", { name: "Delete user" }).click();
    await expect(dialog).toBeHidden({ timeout: 20_000 });
    await expect(row(casey.email)).toHaveCount(0, { timeout: 20_000 });
    await expect(row(avery.email)).toBeVisible();

    // Delete Household: it goes with everyone in it, and the page is left for the Users list.
    await confirmByTyping(page, "Delete Household", `Delete ${blake.name}'s Household`, `${blake.name}'s Household`, "Delete Household");
    await expect(page).toHaveURL("/admin/users", { timeout: 20_000 });
    await page.goto(`/admin/users?search=${stamp}`);
    await expect(page.getByText(`No user's name or email contains “${stamp}”.`)).toBeVisible({ timeout: 20_000 });

    await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Action log" }).click();
    const log = page.getByRole("table", { name: "Action log" });
    const entry = (action: string, subject: string) => log.getByRole("row").filter({ hasText: action }).filter({ hasText: subject });
    await expect(entry("Deleted a Household", blake.email)).toBeVisible({ timeout: 20_000 });
    await expect(entry("Deleted a user", casey.email)).toBeVisible();
    await expect(entry("Made Owner", blake.email)).toBeVisible();
  } finally {
    await page.context().close();
  }
});

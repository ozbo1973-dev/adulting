import { expect, test, type Page } from "@playwright/test";
import { signInAsAdministrator, signInAsUser } from "./people";
import { clickUntil, TRY_TIMEOUT } from "./retry";
import { createUser, joinHousehold } from "./server";

// Support Access: a user switching it on and off in Settings; an Administrator using Adulting as them while it's on,
// with the "Viewing as" banner and without what they can't do; and the user told about it afterwards. The users and
// the Administrator are made for the run, so the demo user's pages never show its banners.
test.describe.configure({ timeout: 120_000 });

const stamp = Date.now();

async function supportAccessSettings(page: Page) {
  await page.goto("/settings");
  const section = page.getByRole("region", { name: "Support Access" });
  await expect(section).toBeVisible({ timeout: 20_000 });
  return section;
}

async function switchOn(page: Page) {
  const section = await supportAccessSettings(page);
  await clickUntil(section.getByRole("button", { name: "Switch on for 24 hours" }), () =>
    expect(section.getByText(/Support Access is on until/)).toBeVisible({ timeout: TRY_TIMEOUT }),
  );
  return section;
}

test("a user switches Support Access on in Settings, and off again", async ({ browser }) => {
  const email = `support-switch-${stamp}@adulting.local`;
  await createUser(`Sam ${stamp}`, email);
  const page = await signInAsUser(browser, email);
  try {
    const section = await supportAccessSettings(page);
    await expect(section.getByText("Support Access is off.")).toBeVisible();

    await switchOn(page);
    await page.reload();
    await expect(section.getByText(/Support Access is on until .+\d{4}, \d{1,2}:\d{2} [AP]M/)).toBeVisible({
      timeout: 20_000,
    });

    await clickUntil(section.getByRole("button", { name: "Switch off Support Access" }), () =>
      expect(section.getByText("Support Access is off.")).toBeVisible({ timeout: TRY_TIMEOUT }),
    );
    await page.reload();
    await expect(section.getByText("Support Access is off.")).toBeVisible({ timeout: 20_000 });
  } finally {
    await page.context().close();
  }
});

test("an Administrator uses Adulting as a user, can't change who's in their Household, and the user is told", async ({
  browser,
}) => {
  const user = { name: `Riley ${stamp}`, email: `riley-${stamp}@adulting.local` };
  const owner = { name: `Morgan ${stamp}`, email: `morgan-${stamp}@adulting.local` };
  const administrator = { name: `Ada Support ${stamp}`, email: `administrator-support-${stamp}@adulting.local` };
  await createUser(owner.name, owner.email);
  await createUser(user.name, user.email);
  // A Partner, so their own Settings offer Leave, which Support Access mustn't.
  await joinHousehold(owner.email, user.email);

  const usersPage = await signInAsUser(browser, user.email);
  const { page } = await signInAsAdministrator(browser, administrator.name, administrator.email);
  try {
    await switchOn(usersPage);
    await expect(
      usersPage.getByRole("region", { name: "Household" }).getByRole("button", { name: "Leave Household" }),
    ).toBeVisible();

    // Use Adulting as them, from the Users list.
    await page.goto(`/admin/users?search=${encodeURIComponent(user.email)}`);
    const useAs = page.getByRole("button", { name: `Use Adulting as ${user.name}` });
    await clickUntil(useAs, () => expect(page).toHaveURL("/", { timeout: TRY_TIMEOUT }));
    const banner = page.getByRole("status").filter({ hasText: `Viewing as ${user.name}` });
    await expect(banner).toBeVisible({ timeout: 20_000 });
    await expect(banner.getByRole("button", { name: "End" })).toBeVisible();

    // What they can't do isn't offered: signing in, Support Access itself, and who is in the Household.
    await page.goto("/settings");
    await expect(page.getByRole("region", { name: "Sign-in" })).toContainText("Using Support Access, you can't", {
      timeout: 20_000,
    });
    await expect(page.getByRole("region", { name: "Support Access" })).toContainText("Using Support Access, you can't");
    await expect(page.getByRole("region", { name: "Household" })).toContainText("invite or remove Partners");
    await expect(page.getByRole("region", { name: "Support Access" }).getByRole("button")).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "Household" }).getByRole("button", { name: "Leave Household" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Send feedback" }),
    ).toHaveCount(0);
    await expect(banner).toBeVisible();

    // End: back to the admin area as themselves.
    await clickUntil(banner.getByRole("button", { name: "End" }), () =>
      expect(page).toHaveURL("/admin", { timeout: TRY_TIMEOUT }),
    );
    await expect(page.getByRole("navigation", { name: "Admin" })).toBeVisible({ timeout: 20_000 });
    await page.goto("/admin/actions");
    const log = page.getByRole("table", { name: "Action log" });
    await expect(
      log.getByRole("row").filter({ hasText: "Started using Support Access" }).filter({ hasText: user.email }),
    ).toBeVisible({
      timeout: 20_000,
    });
    await expect(
      log.getByRole("row").filter({ hasText: "Ended using Support Access" }).filter({ hasText: user.email }),
    ).toBeVisible();

    // The user is told at their next page load, until they dismiss it.
    await usersPage.goto("/");
    const used = usersPage
      .getByRole("status")
      .filter({ hasText: `${administrator.name}, an Administrator, used your Support Access` });
    await expect(used).toBeVisible({ timeout: 20_000 });
    await clickUntil(used.getByRole("button", { name: "Dismiss" }), () =>
      expect(used).toBeHidden({ timeout: TRY_TIMEOUT }),
    );
    await usersPage.reload();
    await expect(usersPage.getByRole("heading").first()).toBeVisible({ timeout: 20_000 });
    await expect(used).toHaveCount(0);
  } finally {
    await page.context().close();
    await usersPage.context().close();
  }
});

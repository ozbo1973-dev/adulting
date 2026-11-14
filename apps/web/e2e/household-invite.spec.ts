import { expect, test, type Browser, type Page } from "@playwright/test";
import { actUntil, TRY_TIMEOUT } from "./retry";
import { inviteLink, verificationLink } from "./server";

// The Owner inviting someone from Settings, then the invitee signing up from the link and joining as a Partner.
// Starts signed in as the demo user (see sign-in.setup.ts), the Owner of their Household; the global setup reseeds them.

// Two browsers, a sign-up and many first-time page compiles under `pnpm dev`: longer than the default 30s.
test.describe.configure({ timeout: 90_000 });

const stamp = Date.now();
const inviteeEmail = `invitee-${stamp}@adulting.local`;
const cancelledEmail = `cancelled-${stamp}@adulting.local`;
const removedEmail = `removed-${stamp}@adulting.local`;
const handedOverEmail = `new-owner-${stamp}@adulting.local`;

/** Invites `email` until it's listed; a click lost to hydration or a refresh is tried again, and a repeat is refused. */
async function invite(page: Page, email: string) {
  await expect(async () => {
    await page.getByLabel("Invite someone by email").fill(email);
    // Exact, as "Resend invite to…" contains it.
    await page.getByRole("button", { name: "Send invite", exact: true }).click({ timeout: TRY_TIMEOUT });
    await expect(page.getByRole("list", { name: "Pending invites" }).getByText(email)).toBeVisible({ timeout: TRY_TIMEOUT });
  }).toPass();
}

/** Signs up from an invite's link in a signed-out browser of their own, and joins; the caller closes its context. */
async function signUpAndJoin(browser: Browser, email: string) {
  const link = await inviteLink(email);
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const invitee = await context.newPage();
  await invitee.goto(link);
  await expect(invitee.getByText(`This invite is for ${email}`)).toBeVisible({ timeout: 20_000 });
  await invitee.getByRole("link", { name: "Create an account" }).click({ timeout: 20_000 });

  const create = invitee.getByRole("button", { name: "Create account" });
  await actUntil(
    create,
    async () => {
      await invitee.getByLabel("Name").fill("Robin Invitee");
      await invitee.getByLabel("Email").fill(email);
      await invitee.getByLabel(/^Password/).fill("correct horse battery staple");
      await create.click({ timeout: TRY_TIMEOUT });
    },
    () => expect(invitee.getByRole("heading", { name: "Check your email" })).toBeVisible({ timeout: TRY_TIMEOUT }),
  );

  // The verification link leads back to the invite, and signs them in.
  await invitee.goto(await verificationLink(email, link));
  await expect(invitee.getByRole("heading", { name: /^Join .+'s Household$/ })).toBeVisible({ timeout: 20_000 });
  const join = invitee.getByRole("button", { name: "Join Household" });
  await actUntil(
    join,
    () => join.click({ timeout: TRY_TIMEOUT }),
    () => expect(invitee).toHaveURL("/", { timeout: TRY_TIMEOUT }),
  );
  return { context, invitee };
}

test("the Owner invites, resends and cancels, and the invitee signs up from the link, joins and leaves", async ({ page, browser }) => {
  await page.goto("/settings");
  const household = page.getByRole("region", { name: "Household" });
  await expect(household.getByText("Owner")).toBeVisible({ timeout: 20_000 });

  await invite(page, inviteeEmail);
  await expect(household.getByRole("listitem").filter({ hasText: inviteeEmail })).toBeVisible();

  const resend = household.getByRole("button", { name: `Resend invite to ${inviteeEmail}` });
  await expect(async () => {
    await resend.click({ timeout: TRY_TIMEOUT });
    await expect(household.getByRole("listitem").filter({ hasText: inviteeEmail }).getByText("Done.")).toBeVisible({ timeout: TRY_TIMEOUT });
  }).toPass();

  await invite(page, cancelledEmail);
  const cancelled = household.getByRole("listitem").filter({ hasText: cancelledEmail });
  await expect(cancelled).toBeVisible();
  await actUntil(
    household.getByRole("button", { name: `Cancel invite to ${cancelledEmail}` }),
    () => household.getByRole("button", { name: `Cancel invite to ${cancelledEmail}` }).click({ timeout: TRY_TIMEOUT }),
    () => expect(cancelled).toHaveCount(0, { timeout: TRY_TIMEOUT }),
  );

  const { context, invitee } = await signUpAndJoin(browser, inviteeEmail);
  try {
    // A Partner sees the Household's list with only Leave, and the due-soon window read-only.
    await invitee.goto("/settings");
    const theirs = invitee.getByRole("region", { name: "Household" });
    await expect(theirs.getByText("Partner")).toBeVisible({ timeout: 20_000 });
    await expect(theirs.getByRole("button")).toHaveCount(1);
    await expect(invitee.getByLabel("Days before the due date")).not.toBeEditable();

    // And the Household's records right away: the demo user's seeded vehicles.
    await invitee.goto("/vehicles");
    await expect(invitee.getByText("Blue Civic").first()).toBeVisible({ timeout: 20_000 });

    await page.reload();
    await expect(household.getByText(inviteeEmail)).toBeVisible();

    // Leaving, after confirming, makes them the Owner of a Household holding a copy.
    await invitee.goto("/settings");
    invitee.on("dialog", (dialog) => dialog.accept());
    const leave = theirs.getByRole("button", { name: "Leave Household" });
    await actUntil(
      leave,
      () => leave.click({ timeout: TRY_TIMEOUT }),
      () => expect(theirs.getByText("Owner")).toBeVisible({ timeout: TRY_TIMEOUT }),
    );
    await invitee.goto("/vehicles");
    await expect(invitee.getByText("Blue Civic").first()).toBeVisible({ timeout: 20_000 });
  } finally {
    await context.close();
  }

  await page.reload();
  await expect(household.getByText(inviteeEmail)).toHaveCount(0);
});

test("the Owner removes a Partner, who keeps a copy", async ({ page, browser }) => {
  await page.goto("/settings");
  const household = page.getByRole("region", { name: "Household" });
  await expect(household.getByText("Owner")).toBeVisible({ timeout: 20_000 });
  await invite(page, removedEmail);

  const { context, invitee } = await signUpAndJoin(browser, removedEmail);
  try {
    await page.reload();
    await expect(household.getByText(removedEmail)).toBeVisible({ timeout: 20_000 });
    page.on("dialog", (dialog) => dialog.accept());
    const remove = household.getByRole("button", { name: "Remove Robin Invitee" });
    await actUntil(
      remove,
      () => remove.click({ timeout: TRY_TIMEOUT }),
      () => expect(household.getByText(removedEmail)).toHaveCount(0, { timeout: TRY_TIMEOUT }),
    );

    await invitee.goto("/settings");
    await expect(invitee.getByRole("region", { name: "Household" }).getByText("Owner")).toBeVisible({ timeout: 20_000 });
  } finally {
    await context.close();
  }
});

test("the Owner makes a Partner the Owner, who hands it back", async ({ page, browser }) => {
  await page.goto("/settings");
  const household = page.getByRole("region", { name: "Household" });
  await expect(household.getByText("Owner")).toBeVisible({ timeout: 20_000 });
  await invite(page, handedOverEmail);

  const { context, invitee } = await signUpAndJoin(browser, handedOverEmail);
  try {
    await page.reload();
    const robin = household.getByRole("listitem").filter({ hasText: handedOverEmail });
    await expect(robin).toBeVisible({ timeout: 20_000 });
    page.on("dialog", (dialog) => dialog.accept());
    const makeOwner = household.getByRole("button", { name: "Make Robin Invitee the Owner" });
    await actUntil(
      makeOwner,
      () => makeOwner.click({ timeout: TRY_TIMEOUT }),
      () => expect(robin.getByText("Owner", { exact: true })).toBeVisible({ timeout: TRY_TIMEOUT }),
    );

    // The demo user is now a Partner: only Leave, which they could now use, and the due-soon window read-only.
    await expect(household.getByRole("button")).toHaveCount(1);
    await expect(household.getByRole("button", { name: "Leave Household" })).toBeEnabled();
    await expect(page.getByLabel("Invite someone by email")).toHaveCount(0);
    await expect(page.getByLabel("Days before the due date")).not.toBeEditable();

    // The new Owner has the controls, and hands the Household back.
    await invitee.goto("/settings");
    const theirs = invitee.getByRole("region", { name: "Household" });
    await expect(invitee.getByLabel("Invite someone by email")).toBeVisible({ timeout: 20_000 });
    await expect(invitee.getByLabel("Days before the due date")).toBeEditable();
    invitee.on("dialog", (dialog) => dialog.accept());
    const handBack = theirs.getByRole("button", { name: /^Make .+ the Owner$/ });
    await actUntil(
      handBack,
      () => handBack.click({ timeout: TRY_TIMEOUT }),
      () => expect(theirs.getByRole("listitem").filter({ hasText: handedOverEmail }).getByText("Partner", { exact: true })).toBeVisible({ timeout: TRY_TIMEOUT }),
    );

    // Owner again, the demo user removes them, leaving the Household as it was.
    await page.reload();
    const remove = household.getByRole("button", { name: "Remove Robin Invitee" });
    await actUntil(
      remove,
      () => remove.click({ timeout: TRY_TIMEOUT }),
      () => expect(household.getByText(handedOverEmail)).toHaveCount(0, { timeout: TRY_TIMEOUT }),
    );
  } finally {
    await context.close();
  }
});

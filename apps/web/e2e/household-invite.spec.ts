import { expect, test, type Page } from "@playwright/test";
import { actUntil, submitUntilSent, TRY_TIMEOUT } from "./retry";
import { inviteLink, verificationLink } from "./server";

// The Owner inviting someone from Settings, then the invitee signing up from the link and joining as a Partner.
// Starts signed in as the demo user (see sign-in.setup.ts), the Owner of their Household; the global setup reseeds them.

const stamp = Date.now();
const inviteeEmail = `invitee-${stamp}@adulting.local`;
const cancelledEmail = `cancelled-${stamp}@adulting.local`;

async function invite(page: Page, email: string) {
  await submitUntilSent(page, "POST", "/api/v1/household/invites", async () => {
    await page.getByLabel("Invite someone by email").fill(email);
    await page.getByRole("button", { name: "Send invite" }).click({ timeout: TRY_TIMEOUT });
  });
}

test("the Owner invites, resends and cancels, and the invitee signs up from the link and joins", async ({ page, browser }) => {
  await page.goto("/settings");
  const household = page.getByRole("region", { name: "Household" });
  await expect(household.getByText("Owner")).toBeVisible({ timeout: 20_000 });

  await invite(page, inviteeEmail);
  await expect(household.getByRole("listitem").filter({ hasText: inviteeEmail })).toBeVisible();

  const resend = household.getByRole("button", { name: `Resend invite to ${inviteeEmail}` });
  await submitUntilSent(page, "POST", "/api/v1/household/invites/" + (await pendingId(page, inviteeEmail)) + "/resend", () => resend.click({ timeout: TRY_TIMEOUT }));
  await expect(household.getByRole("listitem").filter({ hasText: inviteeEmail })).toBeVisible();

  await invite(page, cancelledEmail);
  const cancelled = household.getByRole("listitem").filter({ hasText: cancelledEmail });
  await expect(cancelled).toBeVisible();
  await actUntil(
    household.getByRole("button", { name: `Cancel invite to ${cancelledEmail}` }),
    () => household.getByRole("button", { name: `Cancel invite to ${cancelledEmail}` }).click({ timeout: TRY_TIMEOUT }),
    () => expect(cancelled).toHaveCount(0, { timeout: TRY_TIMEOUT }),
  );

  // The invitee, signed out in a browser of their own.
  const link = await inviteLink(inviteeEmail);
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  try {
    const invitee = await context.newPage();
    await invitee.goto(link);
    await expect(invitee.getByText(`This invite is for ${inviteeEmail}`)).toBeVisible({ timeout: 20_000 });
    await invitee.getByRole("link", { name: "Create an account" }).click({ timeout: 20_000 });

    const create = invitee.getByRole("button", { name: "Create account" });
    await actUntil(
      create,
      async () => {
        await invitee.getByLabel("Name").fill("Robin Invitee");
        await invitee.getByLabel("Email").fill(inviteeEmail);
        await invitee.getByLabel(/^Password/).fill("correct horse battery staple");
        await create.click({ timeout: TRY_TIMEOUT });
      },
      () => expect(invitee.getByRole("heading", { name: "Check your email" })).toBeVisible({ timeout: TRY_TIMEOUT }),
    );

    // The verification link leads back to the invite, and signs them in.
    await invitee.goto(await verificationLink(inviteeEmail, link));
    await expect(invitee.getByRole("heading", { name: /^Join .+'s Household$/ })).toBeVisible({ timeout: 20_000 });
    const join = invitee.getByRole("button", { name: "Join Household" });
    await actUntil(
      join,
      () => join.click({ timeout: TRY_TIMEOUT }),
      () => expect(invitee).toHaveURL("/", { timeout: TRY_TIMEOUT }),
    );

    // A Partner sees the Household's list with no controls, and the due-soon window read-only.
    await invitee.goto("/settings");
    const theirs = invitee.getByRole("region", { name: "Household" });
    await expect(theirs.getByText("Partner")).toBeVisible({ timeout: 20_000 });
    await expect(theirs.getByRole("button")).toHaveCount(0);
    await expect(invitee.getByLabel("Days before the due date")).not.toBeEditable();

    // And the Household's records right away: the demo user's seeded vehicles.
    await invitee.goto("/vehicles");
    await expect(invitee.getByText("Blue Civic").first()).toBeVisible({ timeout: 20_000 });
  } finally {
    await context.close();
  }

  await page.reload();
  await expect(household.getByText(inviteeEmail)).toBeVisible();
});

/** The id of the pending invite to `email`, from the page's data. */
async function pendingId(page: Page, email: string) {
  const res = await page.request.get("/api/v1/household");
  const { invites } = (await res.json()) as { invites: { id: string; email: string }[] };
  return invites.find((invite) => invite.email === email)!.id;
}

import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInAsAdministrator, signInAsUser } from "./people";
import { confirmDialog, openDialog, submitUntilSent, TRY_TIMEOUT } from "./retry";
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
      // Exact, as each piece of Feedback has a "Set status" of its own.
      await page.getByLabel("Status", { exact: true }).selectOption("New");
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

/** The New count the admin nav's Feedback link carries; tests run one at a time, so nobody else changes it meanwhile. */
async function newCountIn(page: Page) {
  const name = await page
    .getByRole("navigation", { name: "Admin" })
    .getByRole("link", { name: /^Feedback/ })
    .innerText();
  return Number(/\((\d+) new\)/.exec(name)?.[1] ?? 0);
}

/** A change before hydration sends nothing, so it's made again until its PATCH is sent. */
async function selectUntilSent(page: Page, path: string, select: Locator, option: string) {
  await submitUntilSent(page, "PATCH", path, async () => {
    await select.selectOption(option, { timeout: TRY_TIMEOUT });
  });
}

test("an Administrator sets Feedback's status and GitHub issue, then deletes it", async ({ browser }) => {
  const gale = { name: `Gale ${stamp}`, email: `gale-${stamp}@adulting.local` };
  const bug = `The total is off ${stamp}`;
  await createUser(gale.name, gale.email);
  const user = await signInAsUser(browser, gale.email);
  try {
    const sent = await user.request.post("/api/v1/feedback", {
      data: { kind: "bug", message: bug, page: "/budget" },
      headers: { origin: "http://localhost:3000" },
    });
    expect(sent.status()).toBe(201);
  } finally {
    await user.context().close();
  }

  const { page } = await signInAsAdministrator(
    browser,
    "Ada Handles Feedback",
    `administrator-handles-feedback-${stamp}@adulting.local`,
  );
  try {
    await page.goto("/admin/feedback");
    const item = page.getByRole("list", { name: "Feedback" }).getByRole("listitem").filter({ hasText: bug });
    await expect(item).toBeVisible({ timeout: 20_000 });
    const listed = (await (await page.request.get("/api/v1/admin/feedback")).json()) as {
      feedback: { id: string; message: string }[];
    };
    const path = `/api/v1/admin/feedback/${listed.feedback.find((feedback) => feedback.message === bug)!.id}`;
    const link = item.getByLabel("GitHub issue link");
    const issue = `https://github.com/ozbo1973-dev/adulting/issues/${stamp}`;

    await submitUntilSent(page, "PATCH", path, async () => {
      await link.fill(issue, { timeout: TRY_TIMEOUT });
      await item.getByRole("button", { name: "Save link" }).click({ timeout: TRY_TIMEOUT });
    });
    await expect(item.getByRole("link", { name: issue })).toBeVisible({ timeout: 20_000 });

    // Refused by the contract the API shares, before it's sent.
    await link.fill("https://gitlab.com/someone/issues/1");
    await item.getByRole("button", { name: "Save link" }).click();
    await expect(item).toContainText("Use a link to a GitHub issue, starting with https://github.com/");

    await item.getByRole("button", { name: "Remove link" }).click();
    await expect(item.getByRole("link", { name: issue })).toHaveCount(0, { timeout: 20_000 });
    await expect(link).toHaveValue("");

    // Any direction: on to Closed, which takes it off the New count, then back to New.
    const newBefore = await newCountIn(page);
    const status = item.getByLabel("Set status");
    await selectUntilSent(page, path, status, "Closed");
    await expect.poll(() => newCountIn(page), { timeout: 20_000 }).toBe(newBefore - 1);
    await selectUntilSent(page, path, status, "New");
    await expect.poll(() => newCountIn(page), { timeout: 20_000 }).toBe(newBefore);
    await page.goto("/admin/feedback?status=new");
    await expect(item).toBeVisible({ timeout: 20_000 });

    await confirmDialog(page, item.getByRole("button", { name: "Delete" }), "Delete Feedback?", "Delete");
    await expect(item).toHaveCount(0, { timeout: 20_000 });
    await expect.poll(() => newCountIn(page), { timeout: 20_000 }).toBe(newBefore - 1);
  } finally {
    await page.context().close();
  }
});

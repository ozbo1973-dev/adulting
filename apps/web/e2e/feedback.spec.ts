import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { signInAsUser } from "./people";
import { actUntil, openDialog, submitUntilSent, TRY_TIMEOUT } from "./retry";
import { createUser } from "./server";

// Sending Feedback from the sidebar. Each test has its own user, so a limit on how much one user sends never trips.
test.describe.configure({ timeout: 120_000 });

const stamp = Date.now();

async function freshUser(browser: Browser, name: string) {
  const email = `feedback-${name.toLowerCase()}-${stamp}@adulting.local`;
  await createUser(`${name} ${stamp}`, email);
  return signInAsUser(browser, email);
}

/** Fills the open dialog and sends it, ending on the thank-you toast with the dialog gone. */
async function send(page: Page, dialog: Locator, message: string) {
  await dialog.getByLabel("Kind").selectOption("Idea");
  await dialog.getByLabel("Message").fill(message);
  await expect(dialog.getByText(`${message.length} of 2,000 characters`)).toBeVisible();
  await submitUntilSent(page, "POST", "/api/v1/feedback", () =>
    dialog.getByRole("button", { name: "Send" }).click({ timeout: TRY_TIMEOUT }),
  );
  // The toast: its message, announced, and the card showing it, with its Dismiss button.
  await expect(page.getByRole("status").filter({ hasText: "Thanks, your feedback was sent." })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Dismiss" })).toBeVisible();
  await expect(dialog).toBeHidden();
}

test("a user sends Feedback from the sidebar and stays on the page they were on", async ({ browser }) => {
  const page = await freshUser(browser, "Quinn");
  try {
    await page.goto("/vehicles");
    await expect(page.getByRole("heading", { name: "Vehicles", level: 1 })).toBeVisible({ timeout: 20_000 });
    const nav = page.getByRole("navigation", { name: "Main" });

    const dialog = await openDialog(page, nav.getByRole("button", { name: "Send feedback" }), "Send feedback");
    await send(page, dialog, "A way to sort vehicles by name would help.");
    await expect(page).toHaveURL(/\/vehicles$/);

    // Opened again, it's clear.
    await openDialog(page, nav.getByRole("button", { name: "Send feedback" }), "Send feedback");
    await expect(dialog.getByLabel("Message")).toHaveValue("");
    await expect(dialog.getByLabel("Kind")).toHaveValue("");
    await expect(dialog.getByText("0 of 2,000 characters")).toBeVisible();
  } finally {
    await page.context().close();
  }
});

test("a user sends Feedback with the sidebar collapsed", async ({ browser }) => {
  const page = await freshUser(browser, "Rowan");
  try {
    await page.goto("/reminders");
    const nav = page.getByRole("navigation", { name: "Main" });
    const setup = nav.getByRole("button", { name: "Setup", exact: true });
    await expect(setup).toBeVisible({ timeout: 20_000 });
    await actUntil(
      setup,
      () => page.getByRole("button", { name: "Toggle sidebar", exact: true }).click({ timeout: TRY_TIMEOUT }),
      () => expect(setup).toBeHidden({ timeout: TRY_TIMEOUT }),
    );

    const dialog = await openDialog(page, nav.getByRole("button", { name: "Send feedback" }), "Send feedback");
    await send(page, dialog, "Collapsed works.");
    await expect(page).toHaveURL(/\/reminders$/);
  } finally {
    await page.context().close();
  }
});

test("a user who has sent a lot of Feedback is told when they can send more, and keeps what they wrote", async ({
  browser,
}) => {
  const page = await freshUser(browser, "Tatum");
  try {
    // The 5 a day allows, through the API.
    for (let i = 1; i <= 5; i++) {
      const res = await page.request.post("/api/v1/feedback", {
        data: { kind: "idea", message: `Idea ${i}`, page: "/" },
        headers: { origin: "http://localhost:3000" },
      });
      expect(res.status()).toBe(201);
    }
    await page.goto("/vehicles");
    await expect(page.getByRole("heading", { name: "Vehicles", level: 1 })).toBeVisible({ timeout: 20_000 });
    const nav = page.getByRole("navigation", { name: "Main" });

    const dialog = await openDialog(page, nav.getByRole("button", { name: "Send feedback" }), "Send feedback");
    await dialog.getByLabel("Kind").selectOption("Bug");
    await dialog.getByLabel("Message").fill("One more thing.");
    await submitUntilSent(page, "POST", "/api/v1/feedback", () =>
      dialog.getByRole("button", { name: "Send" }).click({ timeout: TRY_TIMEOUT }),
    );

    await expect(
      dialog.getByText(/^You've sent a lot of feedback recently\. You can send more in 2[34] hours\.$/),
    ).toBeVisible();
    await expect(dialog.getByLabel("Message")).toHaveValue("One more thing.");
    await expect(dialog.getByLabel("Kind")).toHaveValue("bug");
    await expect(page.getByRole("status").filter({ hasText: "Thanks, your feedback was sent." })).toHaveCount(0);
  } finally {
    await page.context().close();
  }
});

test("a user on a phone sends Feedback from the drawer, which closes for the dialog", async ({ browser }) => {
  const page = await freshUser(browser, "Sky");
  try {
    // The user's own browser, so the viewport is set on it rather than with test.use.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/appointments");
    await expect(page.getByRole("heading", { name: "Appointments", level: 1 })).toBeVisible({ timeout: 20_000 });

    const drawer = await openDialog(page, page.getByRole("button", { name: "Toggle sidebar" }), "Sidebar");
    await drawer.getByRole("button", { name: "Send feedback" }).click();
    const dialog = page.getByRole("dialog", { name: "Send feedback" });
    await expect(dialog).toBeVisible();
    await expect(drawer).toBeHidden();

    await send(page, dialog, "Sent from my phone.");
    await expect(page).toHaveURL(/\/appointments$/);
  } finally {
    await page.context().close();
  }
});

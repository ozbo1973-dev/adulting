import { expect, test } from "@playwright/test";
import { signInThroughTheForm } from "./people";
import { clickUntil, submitUntilSent, TRY_TIMEOUT } from "./retry";
import { createTestAdministrator, TEST_PASSWORD, totpCode } from "./server";

// An Administrator's first sign-in, which sets up TOTP (the QR code, its setup key and a code from the app), then a
// later sign-in, which asks for a code. The Administrator is made for the run, as `pnpm admin:create` would.
test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ timeout: 90_000 });

const email = `administrator-${Date.now()}@adulting.local`;

test("an Administrator sets up TOTP at their first sign-in, and gives a code at the next", async ({ page }) => {
  await createTestAdministrator("Ada Lovelace", email);

  // Their password alone signs them in, to the setup page and nowhere else.
  await signInThroughTheForm(page, email, () => expect(page).toHaveURL("/two-factor-setup", { timeout: TRY_TIMEOUT }));
  await page.goto("/admin");
  await expect(page).toHaveURL("/two-factor-setup", { timeout: 20_000 });

  await submitUntilSent(page, "POST", "/api/auth/two-factor/enable", async () => {
    await page.getByLabel("Password").fill(TEST_PASSWORD);
    await page.getByRole("button", { name: "Continue" }).click({ timeout: TRY_TIMEOUT });
  });
  await expect(page.getByRole("img", { name: "QR code for your authenticator app" })).toBeVisible();
  await expect(page.getByRole("link", { name: "open it in the app" })).toHaveAttribute("href", /^otpauth:\/\/totp\//);
  const setupKey = await page.getByLabel("Setup key").innerText();

  await page.getByLabel("Code", { exact: true }).fill(await totpCode(setupKey));
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByRole("navigation", { name: "Admin" })).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL("/admin");

  await clickUntil(page.getByRole("button", { name: "Sign out" }), () =>
    expect(page).toHaveURL("/sign-in", { timeout: TRY_TIMEOUT }),
  );

  // Now the password leads to a code, and the code into the admin area.
  await signInThroughTheForm(page, email, () =>
    expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible({ timeout: TRY_TIMEOUT }),
  );
  await page.getByLabel("Code", { exact: true }).fill(await totpCode(setupKey));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Admin" })).toBeVisible({ timeout: 20_000 });
});

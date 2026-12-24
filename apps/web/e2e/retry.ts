import { expect, type Locator, type Page } from "@playwright/test";

/** How long one try may wait on the page before the action is tried again. */
export const TRY_TIMEOUT = 2_000;

/**
 * Does `act`, which ends by making `target` go away, until `done` passes: an action before hydration does
 * nothing, so it's tried again. Once `target` is gone the action took and only the refresh after it was slow,
 * so it isn't repeated; repeating it would wait on something gone until the test times out.
 */
export async function actUntil(target: Locator, act: () => Promise<void>, done: () => Promise<void>) {
  await expect(async () => {
    if (await target.isVisible()) await act();
    await done();
  }).toPass();
}

/** Clicks `button`, which goes away once the click takes, until `done` passes; see actUntil. */
export function clickUntil(button: Locator, done: () => Promise<void>) {
  return actUntil(button, () => button.click({ timeout: TRY_TIMEOUT }), done);
}

/**
 * Clicks `trigger` until the dialog named `name` shows, and returns it: a click before hydration does nothing, so
 * it's tried again. Once the dialog is open it isn't clicked again, however slowly it appeared: the modal covers the
 * trigger, so another click would wait on it until the test times out.
 */
export async function openDialog(page: Page, trigger: Locator, name: string | RegExp) {
  const dialog = page.getByRole("dialog", { name });
  await expect(async () => {
    if (!(await dialog.isVisible())) await trigger.click({ timeout: TRY_TIMEOUT });
    await expect(dialog).toBeVisible({ timeout: TRY_TIMEOUT });
  }).toPass();
  return dialog;
}

/**
 * Opens the confirmation `title` that `trigger` asks (see openDialog), confirms with `confirmLabel`, and waits for the
 * dialog to close. Delete buttons ask "Delete {what}?", e.g. "Delete category?", confirmed with "Delete".
 */
export async function confirmDialog(page: Page, trigger: Locator, title: string | RegExp, confirmLabel: string) {
  const dialog = await openDialog(page, trigger, title);
  await dialog.getByRole("button", { name: confirmLabel, exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** Deletes with `button`, a Delete button, confirming in its dialog, e.g. "Delete category?". */
export function confirmDelete(page: Page, button: Locator) {
  return confirmDialog(page, button, /^Delete [a-z ]+\?$/, "Delete");
}

/**
 * Opens the confirm dialog `title` with `trigger` (see openDialog), types `expected` into its "to confirm" field, and
 * confirms with `confirmLabel`, waiting for the dialog to close.
 */
export async function confirmByTyping(page: Page, trigger: Locator, title: string | RegExp, expected: string, confirmLabel: string) {
  const dialog = await openDialog(page, trigger, title);
  await dialog.getByLabel(/to confirm$/).fill(expected);
  await dialog.getByRole("button", { name: confirmLabel }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
}

/**
 * Does `act`, which submits a form, until it sends `method` to `path`: a submit before hydration reloads the page
 * instead of sending it, so it's tried again. Once sent it isn't repeated, however slow the refresh after it, so a
 * slow refresh can't add the record twice.
 */
export async function submitUntilSent(page: Page, method: string, path: string, act: () => Promise<void>) {
  await expect(async () => {
    const sent = page.waitForRequest(
      (request) => request.method() === method && new URL(request.url()).pathname === path,
      { timeout: TRY_TIMEOUT },
    );
    await act();
    await sent;
  }).toPass();
}

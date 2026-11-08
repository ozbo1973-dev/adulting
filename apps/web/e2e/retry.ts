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

import { expect, type Locator } from "@playwright/test";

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

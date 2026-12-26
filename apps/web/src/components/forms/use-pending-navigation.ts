"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

/** What a call came to: its data, or the message to show. */
export type Outcome<T> = { data: T; error?: never } | { data?: never; error: string };

export type Navigation<T> = {
  /** Returns `undefined` to stay on the page. Only called on success. */
  navigateTo?: (data: T) => string | undefined;
  /** Adds the page to the history, so Back returns to this one. By default it replaces this one. */
  push?: boolean;
};

/**
 * The pending state of one call at a time. When a call's success leads to another page, pending lasts until that
 * page and the refreshed layout have rendered.
 */
export function usePendingNavigation() {
  const router = useRouter();
  const [calling, setCalling] = useState(false);
  const [navigating, startNavigation] = useTransition();

  /** `call` must not throw. Resolves as soon as the call finishes, without waiting for the navigation. */
  async function run<T>(call: () => Promise<Outcome<T>>, { navigateTo, push }: Navigation<T> = {}) {
    setCalling(true);
    const outcome = await call();
    // Everything from here is synchronous, so React renders no gap between the call ending and the navigation starting.
    setCalling(false);
    const path = outcome.error === undefined ? navigateTo?.(outcome.data) : undefined;
    if (path !== undefined) {
      startNavigation(() => {
        if (push) router.push(path);
        else router.replace(path);
        router.refresh();
      });
    }
    return { outcome, navigated: path !== undefined };
  }

  return { run, pending: calling || navigating };
}

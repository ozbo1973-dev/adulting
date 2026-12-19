// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { startTransition } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePendingNavigation, type Navigation, type Outcome } from "./use-pending-navigation";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

/** Renders the hook, keeping every pending value it rendered with, oldest first. */
function renderPending() {
  const rendered: boolean[] = [];
  const { result } = renderHook(() => {
    const hook = usePendingNavigation();
    rendered.push(hook.pending);
    return hook;
  });
  return { result, rendered };
}

/** Starts `run`, lets its pending state render, then settles the call with `outcome`. Resolves to what `run` does. */
async function runTo<T>(
  hook: { current: ReturnType<typeof usePendingNavigation> },
  outcome: Outcome<T>,
  navigation?: Navigation<T>,
) {
  let settle: (outcome: Outcome<T>) => void = () => {};
  const call = new Promise<Outcome<T>>((resolve) => (settle = resolve));
  let running: ReturnType<typeof hook.current.run<T>> | undefined;
  act(() => {
    running = hook.current.run(() => call, navigation);
  });
  expect(hook.current.pending).toBe(true);
  return act(async () => {
    settle(outcome);
    return running;
  });
}

/** Makes `navigate` take until `finish` is called, as Next does while it loads a page inside a transition. */
function holdNavigation(navigate: typeof router.replace, onNavigate: () => void) {
  let finish = () => {};
  const loaded = new Promise<void>((resolve) => (finish = resolve));
  navigate.mockImplementation(() => {
    onNavigate();
    startTransition(() => loaded);
  });
  return () => finish();
}

describe("usePendingNavigation", () => {
  it("stays pending from the call until the page it replaces this one with has rendered", async () => {
    const { result, rendered } = renderPending();
    let pendingAtNavigation: boolean | undefined;
    const finish = holdNavigation(router.replace, () => (pendingAtNavigation = result.current.pending));

    await runTo(result, { data: "ada" }, { navigateTo: (name) => `/users/${name}` });

    expect(pendingAtNavigation).toBe(true);
    expect(router.replace).toHaveBeenCalledExactlyOnceWith("/users/ada");
    expect(router.refresh).toHaveBeenCalledOnce();
    expect(router.refresh).toHaveBeenCalledAfter(router.replace);
    expect(router.push).not.toHaveBeenCalled();
    // Idle, then pending without a gap.
    expect(rendered.lastIndexOf(false)).toBe(0);
    expect(result.current.pending).toBe(true);

    await act(async () => finish());
    expect(result.current.pending).toBe(false);
  });

  it("stays pending in the same way when it pushes the page", async () => {
    const { result, rendered } = renderPending();
    let pendingAtNavigation: boolean | undefined;
    const finish = holdNavigation(router.push, () => (pendingAtNavigation = result.current.pending));

    await runTo(result, { data: "ada" }, { navigateTo: (name) => `/users/${name}`, push: true });

    expect(pendingAtNavigation).toBe(true);
    expect(router.push).toHaveBeenCalledExactlyOnceWith("/users/ada");
    expect(router.refresh).toHaveBeenCalledOnce();
    expect(router.refresh).toHaveBeenCalledAfter(router.push);
    expect(router.replace).not.toHaveBeenCalled();
    expect(rendered.lastIndexOf(false)).toBe(0);
    expect(result.current.pending).toBe(true);

    await act(async () => finish());
    expect(result.current.pending).toBe(false);
  });

  it.each([
    ["has no navigateTo", undefined],
    ["stays on the page", { navigateTo: () => undefined }],
  ])("ends pending without navigating when a success %s", async (_, navigation) => {
    const { result } = renderPending();

    const ran = await runTo(result, { data: "ada" }, navigation);

    expect(ran).toEqual({ outcome: { data: "ada" }, navigated: false });
    expect(result.current.pending).toBe(false);
    expectNoNavigation();
  });

  it("ends pending without navigating when the call fails", async () => {
    const { result } = renderPending();

    const ran = await runTo(result, { error: "Couldn't save." }, { navigateTo: () => "/" });

    expect(ran).toEqual({ outcome: { error: "Couldn't save." }, navigated: false });
    expect(result.current.pending).toBe(false);
    expectNoNavigation();
  });
});

function expectNoNavigation() {
  expect(router.replace).not.toHaveBeenCalled();
  expect(router.push).not.toHaveBeenCalled();
  expect(router.refresh).not.toHaveBeenCalled();
}

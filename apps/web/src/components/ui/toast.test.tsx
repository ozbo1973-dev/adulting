// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dialog, DialogContent, DialogTitle } from "./dialog";
import { TOAST_DURATION_MS, ToastProvider, useToast } from "./toast";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A button that shows a toast, as a page's client code would. */
function Shower({ message = "Thanks, your feedback was sent." }: { message?: string }) {
  const toast = useToast();
  return (
    <button type="button" onClick={() => toast(message)}>
      Send
    </button>
  );
}

/** The toast on screen showing `message`, if there is one. (The status region also holds it, for screen readers.) */
function shown(message: string) {
  return screen.queryByText(message, { selector: "p" });
}

function click(name: string) {
  act(() => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

describe("toast", () => {
  it("shows the message in a polite status region", () => {
    render(
      <ToastProvider>
        <Shower />
      </ToastProvider>,
    );
    const region = screen.getByRole("status");
    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(region.textContent).toBe("");

    click("Send");

    // Only the message: the Dismiss button isn't read out as part of it.
    expect(region.textContent).toBe("Thanks, your feedback was sent.");
  });

  it("doesn't move focus", () => {
    render(
      <ToastProvider>
        <Shower />
      </ToastProvider>,
    );
    const send = screen.getByRole("button", { name: "Send" });
    send.focus();

    click("Send");

    expect(document.activeElement).toBe(send);
  });

  it("goes away by itself after a few seconds", () => {
    render(
      <ToastProvider>
        <Shower />
      </ToastProvider>,
    );
    click("Send");

    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS - 1));
    expect(shown("Thanks, your feedback was sent.")).not.toBeNull();

    act(() => vi.advanceTimersByTime(1));
    expect(shown("Thanks, your feedback was sent.")).toBeNull();
  });

  it("is dismissed sooner with its Dismiss button", () => {
    render(
      <ToastProvider>
        <Shower />
      </ToastProvider>,
    );
    click("Send");

    click("Dismiss");

    expect(shown("Thanks, your feedback was sent.")).toBeNull();
  });

  it("is dismissed with Esc from its Dismiss button", () => {
    render(
      <ToastProvider>
        <Shower />
      </ToastProvider>,
    );
    click("Send");

    act(() => {
      fireEvent.keyDown(screen.getByRole("button", { name: "Dismiss" }), { key: "Escape" });
    });

    expect(shown("Thanks, your feedback was sent.")).toBeNull();
  });

  it("stays up while hovered, then goes away once the pointer leaves", () => {
    render(
      <ToastProvider>
        <Shower />
      </ToastProvider>,
    );
    click("Send");
    const toast = screen.getByRole("button", { name: "Dismiss" });

    act(() => {
      fireEvent.pointerEnter(toast);
    });
    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS * 2));
    expect(shown("Thanks, your feedback was sent.")).not.toBeNull();

    act(() => {
      fireEvent.pointerLeave(toast);
    });
    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS));
    expect(shown("Thanks, your feedback was sent.")).toBeNull();
  });

  it("replaces the toast showing with a newer one, which gets its full time", () => {
    function Two() {
      const toast = useToast();
      return (
        <>
          <button type="button" onClick={() => toast("First")}>
            First
          </button>
          <button type="button" onClick={() => toast("Second")}>
            Second
          </button>
        </>
      );
    }
    render(
      <ToastProvider>
        <Two />
      </ToastProvider>,
    );
    click("First");
    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS - 1000));

    click("Second");

    const region = screen.getByRole("status");
    expect(region.textContent).not.toContain("First");
    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS - 1));
    expect(region.textContent).toContain("Second");
  });

  it("stays up when the component that showed it goes away, such as a closing dialog", () => {
    function Page() {
      const [open, setOpen] = useState(true);
      const toast = useToast();
      return open ? (
        <button
          type="button"
          onClick={() => {
            toast("Sent");
            setOpen(false);
          }}
        >
          Send and close
        </button>
      ) : null;
    }
    render(
      <ToastProvider>
        <Page />
      </ToastProvider>,
    );

    click("Send and close");

    expect(screen.queryByRole("button", { name: "Send and close" })).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Sent");
  });

  it("gives focus back to where it came from when dismissed by keyboard", () => {
    render(
      <ToastProvider>
        <Shower />
      </ToastProvider>,
    );
    const send = screen.getByRole("button", { name: "Send" });
    send.focus();
    click("Send");
    act(() => screen.getByRole("button", { name: "Dismiss" }).focus());

    act(() => {
      fireEvent.keyDown(screen.getByRole("button", { name: "Dismiss" }), { key: "Escape" });
    });

    expect(document.activeElement).toBe(send);
  });

  it("times out a newer toast that replaced one whose Dismiss button had focus", () => {
    function Two() {
      const toast = useToast();
      return (
        <>
          <button type="button" onClick={() => toast("First")}>
            First
          </button>
          <button type="button" onClick={() => toast("Second")}>
            Second
          </button>
        </>
      );
    }
    render(
      <ToastProvider>
        <Two />
      </ToastProvider>,
    );
    click("First");
    act(() => screen.getByRole("button", { name: "Dismiss" }).focus());

    click("Second");
    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS));

    expect(shown("Second")).toBeNull();
  });

  it("is still heard by screen readers while a modal dialog hides the rest of the page", () => {
    function Page() {
      const [open, setOpen] = useState(true);
      const toast = useToast();
      return (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogTitle>Feedback</DialogTitle>
            <button type="button" onClick={() => toast("Sent")}>
              Send
            </button>
          </DialogContent>
        </Dialog>
      );
    }
    render(
      <ToastProvider>
        <Page />
      </ToastProvider>,
    );
    click("Send");

    // The dialog sets aria-hidden on the rest of the page, but leaves aria-live regions (and their ancestors) alone.
    expect(document.querySelector("[aria-hidden=true]")).not.toBeNull();
    const region = screen.getByRole("status");
    expect(region.closest("[aria-hidden=true]")).toBeNull();
    expect(region.textContent).toBe("Sent");
  });

  it("is announced when shown by a modal dialog as it closes", () => {
    function Page() {
      const [open, setOpen] = useState(true);
      const toast = useToast();
      return (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogTitle>Feedback</DialogTitle>
            <button
              type="button"
              onClick={() => {
                toast("Sent");
                setOpen(false);
              }}
            >
              Send and close
            </button>
          </DialogContent>
        </Dialog>
      );
    }
    render(
      <ToastProvider>
        <Page />
      </ToastProvider>,
    );

    click("Send and close");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Sent");
  });

  it("can't be shown outside a ToastProvider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Shower />)).toThrow(/ToastProvider/);
  });
});

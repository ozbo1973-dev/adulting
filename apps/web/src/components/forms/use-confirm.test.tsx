// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmButton, useConfirm } from "./use-confirm";

afterEach(cleanup);

/** A button that runs `action` once the user confirms, as the app's Delete buttons do. */
function Asker({ action, message = 'Delete the category "Rent"?' }: { action: () => void; message?: string }) {
  const { ask, dialog } = useConfirm();
  return (
    <>
      {dialog}
      <button
        type="button"
        onClick={async () => {
          if (await ask({ title: "Delete category?", message, confirmLabel: "Delete", destructive: true })) action();
        }}
      >
        Ask
      </button>
    </>
  );
}

async function click(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

describe("useConfirm", () => {
  it("opens a dialog named by its title, showing the message", async () => {
    render(<Asker action={() => {}} />);
    expect(screen.queryByRole("dialog")).toBeNull();

    await click("Ask");

    const dialog = screen.getByRole("dialog", { name: "Delete category?" });
    expect(dialog.textContent).toContain('Delete the category "Rent"?');
  });

  it("keeps the message's line breaks", async () => {
    render(<Asker action={() => {}} message={"Archive it?\n\nIt's still planned in Jan 2027."} />);
    await click("Ask");

    const message = screen.getByText(/Archive it\?/);
    expect(message.textContent).toBe("Archive it?\n\nIt's still planned in Jan 2027.");
    expect(message.className).toContain("whitespace-pre-line");
  });

  it("does nothing on Cancel", async () => {
    const action = vi.fn();
    render(<Asker action={action} />);
    await click("Ask");

    await click("Cancel");

    expect(action).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does nothing on Esc", async () => {
    const action = vi.fn();
    render(<Asker action={action} />);
    await click("Ask");

    await act(async () => {
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    });

    expect(action).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does nothing on a click outside", async () => {
    const action = vi.fn();
    render(<Asker action={action} />);
    await click("Ask");

    // Radix listens for a pointer down outside from the tick after opening, and closes on the click that follows it.
    await act(() => new Promise((resolve) => setTimeout(resolve)));
    const overlay = document.querySelector('[data-slot="dialog-overlay"]')!;
    await act(async () => {
      fireEvent.pointerDown(overlay);
      fireEvent.click(overlay);
    });

    expect(action).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("moves focus to Cancel, and back to what had it on closing", async () => {
    render(<Asker action={() => {}} />);
    const ask = screen.getByRole("button", { name: "Ask" });
    ask.focus();
    await click("Ask");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));

    await click("Cancel");

    // Radix moves focus back after a tick.
    await waitFor(() => expect(document.activeElement).toBe(ask));
  });

  it("runs the action once on confirming, and closes", async () => {
    const action = vi.fn();
    render(<Asker action={action} />);
    await click("Ask");

    await click("Delete");

    expect(action).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("ConfirmButton runs onConfirm only once the user confirms", async () => {
    const action = vi.fn();
    render(
      <ConfirmButton
        confirmation={{
          title: "Archive category?",
          message: "Archive Rent?",
          confirmLabel: "Archive",
          destructive: false,
        }}
        onConfirm={action}
      >
        Archive it
      </ConfirmButton>,
    );

    await click("Archive it");
    expect(screen.getByRole("dialog", { name: "Archive category?" })).toBeTruthy();
    await click("Cancel");
    expect(action).not.toHaveBeenCalled();

    await click("Archive it");
    await click("Archive");
    expect(action).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("answers no if the caller unmounts while asking", async () => {
    let answer: Promise<boolean> | undefined;
    function Caller() {
      const { ask, dialog } = useConfirm();
      return (
        <>
          {dialog}
          <button
            type="button"
            onClick={() => {
              answer = ask({ title: "Delete?", message: "Delete it?", confirmLabel: "Delete", destructive: true });
            }}
          >
            Ask
          </button>
        </>
      );
    }
    const { unmount } = render(<Caller />);
    await click("Ask");

    unmount();

    await expect(answer).resolves.toBe(false);
  });
});

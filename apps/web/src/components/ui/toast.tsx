"use client";

import { XIcon } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useState } from "react";

/** How long a toast stays up unless it's hovered, focused or dismissed. */
export const TOAST_DURATION_MS = 5000;

type Toast = { id: number; message: string };

const ShowToast = createContext<((message: string) => void) | null>(null);

/**
 * A brief message over the page confirming something was done, e.g. "Thanks, your feedback was sent." It's announced
 * politely to screen readers without taking focus, and goes away after `TOAST_DURATION_MS`, or sooner with its Dismiss
 * button or Esc. It waits while hovered or focused. A newer toast replaces the one showing.
 *
 * The AppShell wraps every signed-in page in a `ToastProvider`, so a toast outlives the dialog or row that showed it.
 *
 *   const toast = useToast();
 *   toast("Thanks, your feedback was sent.");
 */
export function useToast() {
  const show = useContext(ShowToast);
  if (!show) throw new Error("useToast must be used inside a ToastProvider");
  return show;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<Toast>();
  const [held, setHeld] = useState({ hovered: false, focused: false });

  const show = useCallback((message: string) => {
    setToast((current) => ({ id: (current?.id ?? 0) + 1, message }));
  }, []);
  const dismiss = useCallback(() => {
    setToast(undefined);
    setHeld({ hovered: false, focused: false });
  }, []);

  const paused = held.hovered || held.focused;
  // A new toast, or one let go of, gets the full time again.
  useEffect(() => {
    if (!toast || paused) return;
    const timer = setTimeout(dismiss, TOAST_DURATION_MS);
    return () => clearTimeout(timer);
  }, [toast, paused, dismiss]);

  return (
    <ShowToast.Provider value={show}>
      {children}
      {/* Always rendered, so screen readers are listening before a message arrives. Above dialogs (z-50), and
          clickable while a modal dialog makes the rest of the page inert to the pointer. */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-4 z-[60] flex justify-center sm:inset-x-auto sm:right-6 sm:bottom-6"
      >
        {toast && (
          <div
            key={toast.id}
            className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border bg-popover p-4 text-sm text-popover-foreground shadow-lg animate-in fade-in-0 slide-in-from-bottom-2"
            onPointerEnter={() => setHeld((h) => ({ ...h, hovered: true }))}
            onPointerLeave={() => setHeld((h) => ({ ...h, hovered: false }))}
            onFocus={() => setHeld((h) => ({ ...h, focused: true }))}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setHeld((h) => ({ ...h, focused: false }));
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") dismiss();
            }}
          >
            <p className="flex-1 break-words">{toast.message}</p>
            <button
              type="button"
              onClick={dismiss}
              className="-m-1 rounded-xs p-1 opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden"
            >
              <XIcon className="size-4" aria-hidden />
              <span className="sr-only">Dismiss</span>
            </button>
          </div>
        )}
      </div>
    </ShowToast.Provider>
  );
}

"use client";

import { ClipboardCopy } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { FormMessage } from "@/components/forms/form-message";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * An Administrator's act that can't be undone, in a dialog opened by `trigger`, that goes ahead only once `expected`
 * (a user's email, or a Household's name) is typed exactly. `act` gets what was typed, for the API to check again.
 * A failure stays open with the error inside; success closes it, then refreshes the page or goes where
 * `navigateTo` says (to leave a page the act removed, say). Reopened before that page renders, its confirm button is
 * still pending.
 *
 *   <ConfirmByTyping title="Make Blake the Owner" expected={blake.email} what="Blake's email" confirmLabel="Make Owner"
 *     trigger={<Button size="sm">Make Owner</Button>} act={(typed) => post({ json: { userId, email: typed } })}>
 *     <p>What happens…</p>
 *   </ConfirmByTyping>
 */
export function ConfirmByTyping({
  title,
  trigger,
  expected,
  what,
  confirmLabel,
  destructive = false,
  act,
  navigateTo,
  children,
}: {
  title: string;
  trigger: React.ReactElement;
  /** What must be typed, exactly, to confirm. */
  expected: string;
  /** What `expected` is, for the field's label "Type Blake's email to confirm": "Blake's email". */
  what: string;
  confirmLabel: string;
  destructive?: boolean;
  act: (typed: string) => Promise<Response>;
  /** The path to go to on success, or `undefined` to stay on the page. */
  navigateTo?: () => string | undefined;
  /** What the act does, shown above the field. */
  children: React.ReactNode;
}) {
  const fieldId = useId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  /** How many copies have succeeded while "Copied" shows; 0 hides it. Each new count re-announces it. */
  const [copies, setCopies] = useState(0);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { run, error, setError, pending } = useApiAction();

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setTyped("");
      clearTimeout(copiedTimer.current);
      setCopies(0);
      setError(undefined);
    }
  }

  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  /** Copies `expected` for pasting into the field. A browser that blocks or lacks the Clipboard API changes nothing: the value can still be selected by hand. */
  async function copy() {
    try {
      await navigator.clipboard.writeText(expected);
      setCopies((count) => count + 1);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopies(0), 2000);
    } catch {}
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (typed.trim() !== expected) return;
    if (!(await run(() => act(typed.trim()), { navigateTo }))) return;
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} aria-label={title} className="flex flex-col gap-5">
          <div className="text-sm text-muted-foreground">{children}</div>
          <div className="flex flex-col gap-2 border-t pt-5">
            <Label htmlFor={fieldId}>Type {what} to confirm</Label>
            {/* Outside the label, so selecting it with the mouse doesn't focus the field. */}
            <div className="flex items-center gap-2">
              <p className="break-all text-sm font-medium text-foreground select-text">{expected}</p>
              <Button type="button" variant="ghost" size="icon" aria-label={`Copy ${what}`} onClick={copy}>
                <ClipboardCopy />
              </Button>
              <span aria-live="polite" className="text-sm text-muted-foreground">
                {/* A new key per copy replaces the text, so a screen reader hears "Copied" again. */}
                {copies > 0 && <span key={copies}>Copied</span>}
              </span>
            </div>
            <Input id={fieldId} value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" spellCheck={false} />
          </div>
          {error && <FormMessage tone="error">{error}</FormMessage>}
          <div className="flex gap-2">
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={pending || typed.trim() !== expected}>
              {confirmLabel}
            </Button>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

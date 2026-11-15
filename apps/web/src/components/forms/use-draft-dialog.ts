"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Open state for an Add `FormDialog` that a link can open filled in from a draft in the URL. With a `draft` it
 * starts open; any close, a save's, Esc's, an outside click's or Cancel's, replaces the URL with `path` to drop the
 * draft, so the next Add opens blank. Pass the result as the dialog's `open` and `onOpenChange`.
 */
export function useDraftDialog(draft: unknown, path: string) {
  const router = useRouter();
  const [open, setOpen] = useState(draft !== undefined);

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next && draft !== undefined) router.replace(path, { scroll: false });
  }

  return { open, onOpenChange };
}

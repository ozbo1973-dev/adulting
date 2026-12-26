"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * For an Add `FormDialog` that a link can open filled in from a draft in the URL; pass the result as the dialog's
 * `open` and `onOpenChange`. Any close, a save's included, replaces the URL with `path` to drop the draft, so the
 * next Add opens blank.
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

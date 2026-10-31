"use client";

// PROTOTYPE (#69), never merge. Floating bar that switches the palette variant (?palette=, kept across pages).
/* eslint-disable no-restricted-syntax, react-hooks/set-state-in-effect -- prototype: the switcher is deliberately off-theme */

import { ChevronLeft, ChevronRight, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

const palettes = [
  { key: "teal", label: "A (Teal)" },
  { key: "indigo", label: "B (Indigo)" },
  { key: "coral", label: "C (Coral)" },
  { key: "current", label: "Current (neutral)" },
] as const;

const storageKey = "prototype-palette";

export function PaletteSwitcher() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { resolvedTheme, setTheme } = useTheme();
  const [palette, setPalette] = useState<string>("teal");

  useEffect(() => {
    const fromUrl = searchParams.get("palette");
    if (fromUrl) localStorage.setItem(storageKey, fromUrl);
    setPalette(fromUrl ?? localStorage.getItem(storageKey) ?? "teal");
  }, [searchParams]);

  useEffect(() => {
    document.documentElement.dataset.palette = palette;
  }, [palette]);

  const cycle = useCallback(
    (step: number) => {
      const index = palettes.findIndex((p) => p.key === palette);
      const next = palettes[(index + step + palettes.length) % palettes.length]!.key;
      setPalette(next);
      localStorage.setItem(storageKey, next);
      const params = new URLSearchParams(searchParams);
      params.set("palette", next);
      router.replace(`${pathname}?${params}`, { scroll: false });
    },
    [palette, pathname, router, searchParams],
  );

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      if (event.key === "ArrowLeft") cycle(-1);
      if (event.key === "ArrowRight") cycle(1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cycle]);

  if (process.env.NODE_ENV === "production") return null;
  const label = palettes.find((p) => p.key === palette)?.label ?? palette;

  return (
    <div className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black px-2 py-1.5 font-mono text-xs text-white shadow-lg ring-1 ring-white/20">
      <button type="button" aria-label="Previous palette" onClick={() => cycle(-1)} className="rounded-full p-1 hover:bg-white/20">
        <ChevronLeft className="size-4" />
      </button>
      <span className="min-w-36 text-center">{label}</span>
      <button type="button" aria-label="Next palette" onClick={() => cycle(1)} className="rounded-full p-1 hover:bg-white/20">
        <ChevronRight className="size-4" />
      </button>
      <span className="mx-1 h-4 w-px bg-white/30" />
      <button
        type="button"
        aria-label="Toggle light or dark"
        onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        className="rounded-full p-1 hover:bg-white/20"
      >
        <Sun className="hidden size-4 dark:block" />
        <Moon className="size-4 dark:hidden" />
      </button>
    </div>
  );
}

import type * as React from "react";
import { cn } from "@/lib/utils";

/**
 * A browser `<select>` styled like `Input`.
 *
 * The open popup is drawn by the browser, and Chrome on Windows draws it light
 * even in dark mode, so in dark mode options and group labels get the popover
 * colours explicitly. Otherwise they inherit the light body text: white on white.
 */
export function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-xs outline-none md:text-sm dark:bg-input/30",
        "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "dark:[&_optgroup]:bg-popover dark:[&_optgroup]:text-popover-foreground dark:[&_option]:bg-popover dark:[&_option]:text-popover-foreground",
        className,
      )}
      {...props}
    />
  );
}

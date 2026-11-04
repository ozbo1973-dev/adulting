import type * as React from "react";
import { cn } from "@/lib/utils";

/** A form's error (announced at once) or its status, e.g. "Saved." */
export function FormMessage({ tone, children }: { tone: "error" | "info"; children: React.ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cn("text-sm", tone === "error" ? "text-destructive" : "text-muted-foreground")}
    >
      {children}
    </p>
  );
}

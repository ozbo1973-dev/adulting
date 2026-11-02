import { cn } from "@/lib/utils";

/** The shell's two content widths: narrow for forms and lists, wide for tables and side-by-side figures. */
export type PageWidth = "narrow" | "wide";

/** A signed-in page's content column, inside the AppShell. Narrow unless the page asks for wide. */
export function PageContent({ width = "narrow", children }: { width?: PageWidth; children: React.ReactNode }) {
  return (
    <div className={cn("mx-auto flex w-full flex-col gap-6", width === "wide" ? "max-w-6xl" : "max-w-2xl")}>
      {children}
    </div>
  );
}

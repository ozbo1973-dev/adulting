import { Sprout } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";

/** The Wordmark's accessible name is just "Adulting": the icon is decorative. */
export function Wordmark({ href, className }: { href?: string; className?: string }) {
  const classes = cn("inline-flex items-center gap-2 font-semibold tracking-tight text-primary", className);
  const content = (
    <>
      <Sprout aria-hidden="true" className="size-[1.1em] shrink-0" />
      Adulting
    </>
  );
  return href ? (
    <Link href={href} className={cn(classes, "underline-offset-4 hover:underline")}>
      {content}
    </Link>
  ) : (
    <span className={classes}>{content}</span>
  );
}

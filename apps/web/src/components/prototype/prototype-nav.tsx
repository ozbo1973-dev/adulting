"use client";

// PROTOTYPE (#69), never merge.

import { Bell, CalendarDays, Car, LayoutDashboard, Menu, Settings, Sprout, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";

const finance = [
  ["Budget", "/finance/budget"],
  ["Transactions", "/finance/transactions"],
  ["Transfers", "/finance/transfers"],
  ["Accounts", "/finance/accounts"],
  ["Categories", "/finance/categories"],
  ["Due Dates", "/finance/due-dates"],
  ["Net Worth", "/finance/net-worth"],
  ["Investments", "/finance/investments"],
  ["Year Totals", "/finance/year-totals"],
  ["Baseline", "/finance/baseline"],
] as const;

function Wordmark() {
  return (
    <Link href="/" className="flex items-center gap-2 text-xl font-semibold tracking-tight text-primary">
      <Sprout className="size-6" />
      Adulting
    </Link>
  );
}

export function PrototypeNav({ unread }: { unread: number }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  const item = (href: string, label: string, Icon?: typeof Bell, extra?: React.ReactNode) => (
    <Link
      key={href}
      href={href}
      onClick={() => setOpen(false)}
      aria-current={isActive(href) ? "page" : undefined}
      className={cn(
        "flex items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors hover:bg-accent hover:text-accent-foreground",
        isActive(href) && "bg-accent font-medium text-accent-foreground",
        !Icon && "pl-9",
      )}
    >
      {Icon && <Icon className="size-4" />}
      <span className="flex-1">{label}</span>
      {extra}
    </Link>
  );

  return (
    <>
      <div className="flex items-center justify-between border-b bg-card px-4 py-3 md:hidden">
        <Wordmark />
        <button type="button" aria-label="Open menu" onClick={() => setOpen(!open)} className="rounded-md p-2 hover:bg-accent">
          <Menu className="size-5" />
        </button>
      </div>
      <aside
        className={cn(
          "w-full shrink-0 flex-col gap-4 border-r bg-card p-4 md:sticky md:top-0 md:flex md:h-dvh md:w-64",
          open ? "flex" : "hidden",
        )}
      >
        <div className="hidden md:block">
          <Wordmark />
        </div>
        <nav aria-label="Main" className="flex flex-1 flex-col gap-0.5 overflow-y-auto">
          {item("/", "Dashboard", LayoutDashboard)}
          <p className="mt-3 flex items-center gap-2 px-3 py-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            <Wallet className="size-4" /> Finance
          </p>
          {finance.map(([label, href]) => item(href, label))}
          <div className="mt-3" />
          {item("/vehicles", "Vehicles", Car)}
          {item("/appointments", "Appointments", CalendarDays)}
          {item(
            "/reminders",
            "Reminders",
            Bell,
            unread > 0 ? (
              <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">{unread}</span>
            ) : null,
          )}
        </nav>
        <div className="flex flex-col gap-2 border-t pt-4">
          {item("/settings", "Settings", Settings)}
          <div className="flex items-center gap-2 px-1">
            <ThemeToggle />
            <SignOutButton />
          </div>
        </div>
      </aside>
    </>
  );
}

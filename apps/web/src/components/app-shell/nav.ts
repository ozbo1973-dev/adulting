import {
  ArrowLeftRight,
  Bell,
  CalendarClock,
  CalendarDays,
  Car,
  ChartLine,
  Landmark,
  PiggyBank,
  Receipt,
  Settings,
  Sigma,
  Tags,
  TrendingUp,
  Wallet,
  type LucideIcon,
} from "lucide-react";

/** A page in the sidebar. */
export type NavItem = { label: string; href: string; icon: LucideIcon };

/** Finance's pages, nested under it in the sidebar. */
export const financeNav: NavItem[] = [
  { label: "Budget", href: "/finance/budget", icon: Wallet },
  { label: "Transactions", href: "/finance/transactions", icon: Receipt },
  { label: "Transfers", href: "/finance/transfers", icon: ArrowLeftRight },
  { label: "Accounts", href: "/finance/accounts", icon: Landmark },
  { label: "Categories", href: "/finance/categories", icon: Tags },
  { label: "Due Dates", href: "/finance/due-dates", icon: CalendarClock },
  { label: "Net Worth", href: "/finance/net-worth", icon: ChartLine },
  { label: "Investments", href: "/finance/investments", icon: TrendingUp },
  { label: "Year Totals", href: "/finance/year-totals", icon: Sigma },
  { label: "Baseline", href: "/finance/baseline", icon: PiggyBank },
];

export const vehiclesNav: NavItem = { label: "Vehicles", href: "/vehicles", icon: Car };
export const appointmentsNav: NavItem = { label: "Appointments", href: "/appointments", icon: CalendarDays };
export const remindersNav: NavItem = { label: "Reminders", href: "/reminders", icon: Bell };
export const settingsNav: NavItem = { label: "Settings", href: "/settings", icon: Settings };

const allNav = [...financeNav, vehiclesNav, appointmentsNav, remindersNav, settingsNav];

/**
 * The href of the sidebar item to mark current on `pathname`: the item's own page, or a detail page under it
 * (a Budget Month under Budget, an Account under Accounts). Undefined on the dashboard and pages outside the nav.
 */
export function currentNavHref(pathname: string): string | undefined {
  return allNav.find(({ href }) => pathname === href || pathname.startsWith(`${href}/`))?.href;
}

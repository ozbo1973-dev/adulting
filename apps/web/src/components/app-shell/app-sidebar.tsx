"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { MouseEvent } from "react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { Wordmark } from "@/components/wordmark";
import { appointmentsNav, currentNavHref, financeNav, remindersNav, settingsNav, vehiclesNav, type NavItem } from "./nav";

/**
 * The signed-in sidebar: the wordmark, each area's pages, then Settings, the theme toggle and sign-out.
 * It collapses to icons on desktop and is a drawer on mobile, which closes once a link is followed.
 */
export function AppSidebar({ unreadReminders }: { unreadReminders: number }) {
  const current = currentNavHref(usePathname());
  const { setOpenMobile } = useSidebar();

  // Any link followed closes the mobile drawer; on desktop the drawer isn't open, so this does nothing.
  function closeOnLink(event: MouseEvent<HTMLElement>) {
    if (event.target instanceof Element && event.target.closest("a")) setOpenMobile(false);
  }

  return (
    <Sidebar collapsible="icon">
      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col" onClick={closeOnLink}>
        <SidebarHeader className="overflow-hidden px-4 py-4 text-lg group-data-[collapsible=icon]:px-2.5">
          <Wordmark href="/" className="whitespace-nowrap" />
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Finance</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {financeNav.map((item) => (
                  <NavLink key={item.href} item={item} current={current} />
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <NavLink item={vehiclesNav} current={current} />
                <NavLink item={appointmentsNav} current={current} />
                <NavLink item={remindersNav} current={current} unread={unreadReminders} />
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <SidebarMenu>
            <NavLink item={settingsNav} current={current} />
          </SidebarMenu>
          <div className="flex items-center gap-2 p-1 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:p-0">
            <ThemeToggle />
            <SignOutButton />
          </div>
        </SidebarFooter>
      </nav>
      <SidebarRail />
    </Sidebar>
  );
}

/** One page's link, marked current when `current` is its href. A count of `unread` shows beside it when above zero. */
function NavLink({ item, current, unread = 0 }: { item: NavItem; current: string | undefined; unread?: number }) {
  const isCurrent = item.href === current;
  const Icon = item.icon;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={isCurrent} tooltip={item.label}>
        <Link href={item.href} aria-current={isCurrent ? "page" : undefined}>
          <Icon aria-hidden="true" />
          <span>{item.label}</span>
          {unread > 0 && <span className="sr-only"> ({unread} unread)</span>}
        </Link>
      </SidebarMenuButton>
      {unread > 0 && (
        <SidebarMenuBadge aria-hidden="true" className="bg-primary text-primary-foreground">
          {unread}
        </SidebarMenuBadge>
      )}
    </SidebarMenuItem>
  );
}

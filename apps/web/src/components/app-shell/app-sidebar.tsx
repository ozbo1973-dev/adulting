"use client";

import { ChevronRight, MessageSquare, Wrench } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useState, type ComponentProps, type MouseEvent } from "react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { SendFeedbackDialog } from "@/components/feedback/send-feedback-dialog";
import { ThemeToggle } from "@/components/theme-toggle";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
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
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { Wordmark } from "@/components/wordmark";
import {
  appointmentsNav,
  currentNavHref,
  financeNav,
  remindersNav,
  settingsNav,
  vehiclesNav,
  type NavItem,
} from "./nav";

const everydayNav = financeNav.filter((item) => item.group !== "setup");
const setupNav = financeNav.filter((item) => item.group === "setup");

export function AppSidebar({
  unreadReminders,
  canSendFeedback,
}: {
  unreadReminders: number;
  /** False while an Administrator is using Support Access, who'd be refused. */
  canSendFeedback: boolean;
}) {
  const pathname = usePathname();
  const current = currentNavHref(pathname);
  const { setOpenMobile } = useSidebar();
  const financeLabelId = useId();
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  // Any link followed closes the mobile drawer; on desktop the drawer isn't open, so this does nothing.
  function closeOnLink(event: MouseEvent<HTMLElement>) {
    if (event.target instanceof Element && event.target.closest("a")) setOpenMobile(false);
  }

  // The drawer closes too, so the dialog opens over the page the Feedback is about.
  function openFeedback() {
    setOpenMobile(false);
    setFeedbackOpen(true);
  }

  return (
    <>
      <Sidebar collapsible="icon">
        <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col" onClick={closeOnLink}>
          <SidebarHeader className="overflow-hidden px-4 py-4 text-lg group-data-[collapsible=icon]:px-2.5">
            <Wordmark href="/" className="whitespace-nowrap" />
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel id={financeLabelId}>Finance</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu aria-labelledby={financeLabelId}>
                  {everydayNav.map((item) => (
                    <NavLink key={item.href} item={item} current={current} />
                  ))}
                  <SetupGroup pathname={pathname} current={current} />
                  {/* Icon mode has no Setup: its pages show as ordinary links, which are hidden otherwise. */}
                  {setupNav.map((item) => (
                    <NavLink
                      key={item.href}
                      item={item}
                      current={current}
                      className="hidden group-data-[collapsible=icon]:block"
                    />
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
              {canSendFeedback && (
                <SidebarMenuItem>
                  <SidebarMenuButton tooltip="Send feedback" onClick={openFeedback}>
                    <MessageSquare aria-hidden="true" />
                    <span>Send feedback</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}
            </SidebarMenu>
            <div className="flex items-center gap-2 p-1 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:p-0">
              <ThemeToggle />
              <SignOutButton />
            </div>
          </SidebarFooter>
        </nav>
        <SidebarRail />
      </Sidebar>
      {/* Outside the Sidebar, which on a phone is a drawer that unmounts what's in it as it closes. */}
      {canSendFeedback && <SendFeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />}
    </>
  );
}

/**
 * Finance's Setup pages under one item that opens and closes, shown only while the sidebar is expanded.
 * It starts open on a Setup page and opens on each move to one, detail pages included; elsewhere only the user
 * opens or closes it. Its state is held here and never remembered between visits.
 */
function SetupGroup({ pathname, current }: { pathname: string; current: string | undefined }) {
  const onSetupPage = setupNav.some((item) => item.href === current);
  const [open, setOpen] = useState(onSetupPage);
  // Adjusted during render rather than in an effect, so the sidebar never paints closed on a Setup page.
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    if (onSetupPage) setOpen(true);
  }
  return (
    <Collapsible asChild open={open} onOpenChange={setOpen} className="group/collapsible">
      <SidebarMenuItem className="group-data-[collapsible=icon]:hidden">
        <CollapsibleTrigger asChild>
          {/* Active only while closed over the current page, which is otherwise marked itself; never aria-current. */}
          <SidebarMenuButton isActive={onSetupPage && !open}>
            <Wrench aria-hidden="true" />
            <span>Setup</span>
            <ChevronRight
              aria-hidden="true"
              className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90"
            />
          </SidebarMenuButton>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenuSub>
            {setupNav.map((item) => (
              <SidebarMenuSubItem key={item.href}>
                <SidebarMenuSubButton asChild isActive={item.href === current}>
                  <PageLink item={item} current={current} />
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  );
}

function NavLink({
  item,
  current,
  unread = 0,
  className,
}: {
  item: NavItem;
  current: string | undefined;
  unread?: number;
  className?: string;
}) {
  return (
    <SidebarMenuItem className={className}>
      <SidebarMenuButton asChild isActive={item.href === current} tooltip={item.label}>
        <PageLink item={item} current={current}>
          {unread > 0 && <span className="sr-only"> ({unread} unread)</span>}
        </PageLink>
      </SidebarMenuButton>
      {unread > 0 && (
        <SidebarMenuBadge aria-hidden="true" className="bg-primary text-primary-foreground">
          {unread}
        </SidebarMenuBadge>
      )}
    </SidebarMenuItem>
  );
}

/** PageLink is the `asChild` child of a sidebar button, so it passes on to the link the props that button merges in. */
function PageLink({
  item,
  current,
  children,
  ...props
}: Omit<ComponentProps<typeof Link>, "href"> & { item: NavItem; current: string | undefined }) {
  const Icon = item.icon;
  return (
    <Link {...props} href={item.href} aria-current={item.href === current ? "page" : undefined}>
      <Icon aria-hidden="true" />
      <span>{item.label}</span>
      {children}
    </Link>
  );
}

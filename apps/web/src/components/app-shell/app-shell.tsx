import { cookies } from "next/headers";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "./app-sidebar";
import { ViewingAsBanner } from "./viewing-as-banner";

/**
 * The layout every signed-in page renders in: the sidebar beside the page's content, which is the `main` landmark.
 * Pages lay out their content with PageContent, choosing its width, and title it with PageHeader.
 */
export async function AppShell({
  unreadReminders,
  viewingAs,
  children,
}: {
  unreadReminders: number;
  /** Whose Adulting an Administrator is using with Support Access (see `viewingAs` in server/session.ts), else null. */
  viewingAs: string | null;
  children: React.ReactNode;
}) {
  // The sidebar remembers being collapsed in this cookie (see components/ui/sidebar.tsx).
  const defaultOpen = (await cookies()).get("sidebar_state")?.value !== "false";
  return (
    <SidebarProvider defaultOpen={defaultOpen}>
      <AppSidebar unreadReminders={unreadReminders} />
      <SidebarInset>
        {viewingAs !== null && <ViewingAsBanner name={viewingAs} />}
        <div className="sticky top-0 z-10 flex h-12 items-center border-b bg-background/90 px-3 backdrop-blur">
          <SidebarTrigger aria-label="Toggle sidebar" className="size-9" />
        </div>
        <div className="px-6 py-8 md:py-12">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}

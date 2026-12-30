import { newFeedbackCount } from "@adulting/api";
import Link from "next/link";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Wordmark } from "@/components/wordmark";
import { getDb } from "@/server/db";
import { requireAdministrator } from "@/server/session";

/** Administrators have no Household, so no AppShell. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireAdministrator();
  const newFeedback = await newFeedbackCount(getDb());
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center justify-between gap-4 border-b px-6">
        <div className="flex items-center gap-3">
          <Wordmark href="/admin" />
          <span className="text-sm text-muted-foreground">Admin</span>
          {/* Each admin page adds its link here. */}
          <nav aria-label="Admin" className="ml-4 flex items-center gap-4 text-sm">
            <Link href="/admin/users" className="underline-offset-4 hover:underline">
              Users
            </Link>
            <Link href="/admin/administrators" className="underline-offset-4 hover:underline">
              Administrators
            </Link>
            <Link href="/admin/actions" className="underline-offset-4 hover:underline">
              Action log
            </Link>
            <Link href="/admin/feedback" className="flex items-center gap-1.5 underline-offset-4 hover:underline">
              Feedback
              {newFeedback > 0 && (
                <>
                  <span className="sr-only"> ({newFeedback} new)</span>
                  <Badge aria-hidden="true">{newFeedback}</Badge>
                </>
              )}
            </Link>
          </nav>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">{user.email}</span>
          <ThemeToggle />
          <SignOutButton />
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-8 md:py-12">{children}</main>
    </div>
  );
}

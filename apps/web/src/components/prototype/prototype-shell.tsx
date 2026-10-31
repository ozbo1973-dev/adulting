// PROTOTYPE (#69), never merge. A rough sidebar shell around every signed-in page, so palettes are judged in context.
// Pages still render their own headers inside it; the real shell (#97) removes those.

import { unreadReminderCount } from "@adulting/api";
import { getDb } from "@/server/db";
import { getSession } from "@/server/session";
import { PrototypeNav } from "./prototype-nav";

export async function PrototypeShell({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) return <>{children}</>;
  const unread = await unreadReminderCount(getDb(), session.user.id);

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <PrototypeNav unread={unread} />
      <div className="min-w-0 flex-1 pb-16">{children}</div>
    </div>
  );
}

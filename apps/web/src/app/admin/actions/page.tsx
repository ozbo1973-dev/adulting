import { ACTION_LOG_LIMIT, listActions, type AdministratorActionKind } from "@adulting/api";
import { PageHeader } from "@/components/app-shell/page-header";
import { EmptyState } from "@/components/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getDb } from "@/server/db";
import { requireAdministrator } from "@/server/session";

// An Administrator has no time zone preference of their own, so times are shown in UTC.
const dateTimeFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

/** What each kind of action reads as in the log. A new kind of action adds its wording here. */
const ACTION_NAMES: Record<AdministratorActionKind, string> = {
  added_administrator: "Added an Administrator",
  started_support_access: "Started using Support Access",
  ended_support_access: "Ended using Support Access",
  made_owner: "Made Owner",
  deleted_user: "Deleted a user",
  deleted_household: "Deleted a Household",
  removed_administrator: "Removed an Administrator",
  reset_two_factor: "Reset an Administrator's 2FA",
};

/** Everything Administrators have done, newest first. */
export default async function AdminActionLogPage() {
  await requireAdministrator();
  const actions = await listActions(getDb());

  return (
    <>
      <PageHeader title="Action log" description={`What Administrators have done, newest first (the latest ${ACTION_LOG_LIMIT}).`} />
      {actions.length === 0 ? (
        <EmptyState>No Administrator has done anything yet.</EmptyState>
      ) : (
        <Table aria-label="Action log">
          <TableHeader>
            <TableRow>
              <TableHead>When (UTC)</TableHead>
              <TableHead>Administrator</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>To</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {actions.map((action) => (
              <TableRow key={action.id}>
                <TableCell>{dateTimeFormat.format(action.at)}</TableCell>
                <TableCell>{action.administratorEmail}</TableCell>
                <TableCell>{ACTION_NAMES[action.action]}</TableCell>
                <TableCell>{action.subject}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}

import { listAdministrators } from "@adulting/api";
import { AddAdministrator } from "@/components/admin/add-administrator";
import { RemoveAdministrator } from "@/components/admin/remove-administrator";
import { ResetTwoFactor } from "@/components/admin/reset-two-factor";
import { PageHeader } from "@/components/app-shell/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getDb } from "@/server/db";
import { requireAdministrator } from "@/server/session";

// An Administrator has no time zone preference of their own, so dates are shown in UTC.
const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

/** Every Administrator, with Add Administrator and Remove. There's always one: whoever is looking. */
export default async function AdminAdministratorsPage() {
  const session = await requireAdministrator();
  const administrators = await listAdministrators(getDb());

  return (
    <>
      <PageHeader title="Administrators" description="The people who run Adulting." actions={<AddAdministrator />} />
      <Table aria-label="Administrators">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Email</TableHead>
            <TableHead>Added</TableHead>
            <TableHead>Two-factor</TableHead>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {administrators.map((administrator) => (
            <TableRow key={administrator.id}>
              <TableCell className="font-medium">{administrator.name}</TableCell>
              <TableCell>{administrator.email}</TableCell>
              <TableCell>{dateFormat.format(administrator.addedAt)}</TableCell>
              <TableCell>{administrator.twoFactorEnabled ? "Set up" : "Not set up yet"}</TableCell>
              <TableCell>
                <div className="flex justify-end gap-2">
                  {/* Nobody resets their own 2FA: another Administrator does, or with only one, the developer script. */}
                  {administrator.id !== session.user.id && administrator.twoFactorEnabled && (
                    <ResetTwoFactor administratorId={administrator.id} name={administrator.name} />
                  )}
                  <RemoveAdministrator administratorId={administrator.id} name={administrator.name} />
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}

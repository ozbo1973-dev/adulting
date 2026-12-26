import { getManagedHousehold } from "@adulting/api";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DeleteHousehold } from "@/components/admin/delete-household";
import { DeleteUser } from "@/components/admin/delete-user";
import { MakeOwner } from "@/components/admin/make-owner";
import { PageHeader } from "@/components/app-shell/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getDb } from "@/server/db";
import { requireAdministrator } from "@/server/session";

// An Administrator has no time zone preference of their own, so dates are shown in UTC.
const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

const ROLE_NAMES = { owner: "Owner", partner: "Partner" } as const;

export default async function AdminHouseholdPage({ params }: PageProps<"/admin/households/[id]">) {
  await requireAdministrator();
  const household = await getManagedHousehold(getDb(), (await params).id);
  if (!household) notFound();
  // Deleting the Owner makes one of these Owner, the first to join unless the Administrator picks another.
  const partnersByJoining = household.people
    .filter((person) => person.role === "partner")
    .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime());

  return (
    <>
      <Link href="/admin/users" className="text-sm underline-offset-4 hover:underline">
        ← Users
      </Link>
      <PageHeader
        title={household.name}
        description="Its people and their roles."
        actions={<DeleteHousehold household={household} people={household.people.length} />}
      />
      <Table aria-label="People">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Email</TableHead>
            <TableHead>Role</TableHead>
            <TableHead>In the Household since</TableHead>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {household.people.map((person) => (
            <TableRow key={person.id}>
              <TableCell className="font-medium">{person.name}</TableCell>
              <TableCell>{person.email}</TableCell>
              <TableCell>{ROLE_NAMES[person.role]}</TableCell>
              <TableCell>{dateFormat.format(person.joinedAt)}</TableCell>
              <TableCell className="text-right">
                <div className="flex justify-end gap-2">
                  {person.role === "partner" && (
                    <MakeOwner householdId={household.id} partner={person} ownerName={household.ownerName} />
                  )}
                  <DeleteUser
                    householdId={household.id}
                    person={person}
                    partners={person.role === "owner" ? partnersByJoining : undefined}
                  />
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}

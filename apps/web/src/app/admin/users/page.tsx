import { listUsers, type ListedUser } from "@adulting/api";
import { userListFilterSchema } from "@adulting/validation";
import Form from "next/form";
import Link from "next/link";
import { UseAdultingAs } from "@/components/admin/use-adulting-as";
import { PageHeader } from "@/components/app-shell/page-header";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getDb } from "@/server/db";
import { requireAdministrator } from "@/server/session";

// An Administrator has no time zone preference of their own, so dates are shown in UTC.
const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const dateTimeFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

const ROLE_NAMES = { owner: "Owner", partner: "Partner" } as const;

/** Every user, searchable by name or email. Administrators aren't users, so aren't listed. */
export default async function AdminUsersPage({ searchParams }: PageProps<"/admin/users">) {
  await requireAdministrator();
  const { search } = await searchParams;
  const filter = userListFilterSchema.safeParse({ search: typeof search === "string" ? search : undefined });
  const searched = filter.success ? (filter.data.search ?? "") : "";
  const users = await listUsers(getDb(), { search: searched });

  return (
    <>
      <PageHeader title="Users" description="Everyone using Adulting, with their Household." />
      <Card>
        <CardContent>
          <Form key={searched} action="/admin/users" className="flex flex-wrap items-end gap-3">
            <div className="flex min-w-64 flex-1 flex-col gap-1">
              <Label htmlFor="user-search">Search by name or email</Label>
              <Input id="user-search" name="search" type="search" defaultValue={searched} />
            </div>
            <Button type="submit" variant="outline">
              Search
            </Button>
            {searched && (
              <Link href="/admin/users" className="text-sm underline-offset-4 hover:underline">
                Everyone
              </Link>
            )}
          </Form>
        </CardContent>
      </Card>
      {users.length === 0 ? (
        <EmptyState>{searched ? `No user's name or email contains “${searched}”.` : "Nobody has signed up yet."}</EmptyState>
      ) : (
        <Table aria-label="Users">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Household</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Joined</TableHead>
              <TableHead>Last sign-in (UTC)</TableHead>
              <TableHead>Support Access (UTC)</TableHead>
              <TableHead>
                <span className="sr-only">Use Adulting as them</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((user) => (
              <UserRow key={user.id} user={user} />
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}

function UserRow({ user }: { user: ListedUser }) {
  return (
    <TableRow>
      <TableCell className="font-medium">{user.name}</TableCell>
      <TableCell>{user.email}</TableCell>
      <TableCell>
        {user.household ? (
          <Link href={`/admin/households/${user.household.id}`} className="underline underline-offset-4">
            {householdName(user.household)}
          </Link>
        ) : (
          householdName(user.household)
        )}
      </TableCell>
      <TableCell>{user.role ? ROLE_NAMES[user.role] : "—"}</TableCell>
      <TableCell>{dateFormat.format(user.joinedAt)}</TableCell>
      <TableCell>{user.lastSignedInAt ? dateTimeFormat.format(user.lastSignedInAt) : "Never"}</TableCell>
      <TableCell>{user.supportAccessEndsAt ? `On until ${dateTimeFormat.format(user.supportAccessEndsAt)}` : "Off"}</TableCell>
      <TableCell>{user.supportAccessEndsAt && <UseAdultingAs userId={user.id} name={user.name} />}</TableCell>
    </TableRow>
  );
}

/** A Household has no name of its own, so it's known by its Owner's. */
function householdName(household: ListedUser["household"]) {
  if (!household) return "None";
  return household.ownerName ? `${household.ownerName}'s` : "No Owner";
}

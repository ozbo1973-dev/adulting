import { PageHeader } from "@/components/app-shell/page-header";
import { requireAdministrator } from "@/server/session";

/** Where an Administrator lands on signing in. Users, Households, Administrators and the Action log come later. */
export default async function AdminHome() {
  const { user } = await requireAdministrator();
  return (
    <>
      <PageHeader title="Admin" description={`Signed in as ${user.name}, an Administrator.`} />
    </>
  );
}

import { SignOutButton } from "@/components/auth/sign-out-button";
import { TotpSetupForm } from "@/components/auth/totp-setup-form";
import { requireAdministratorWithoutTotp } from "@/server/session";

/** Where an Administrator sets up TOTP before reaching the admin area, at their first sign-in or after a reset. */
export default async function TotpSetupPage() {
  await requireAdministratorWithoutTotp();
  return (
    <div className="flex flex-col gap-4">
      <TotpSetupForm />
      <SignOutButton />
    </div>
  );
}

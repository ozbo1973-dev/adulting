import { SignOutButton } from "@/components/auth/sign-out-button";
import { TotpSetupForm } from "@/components/auth/totp-setup-form";
import { requireAdministrator } from "@/server/session";

/** Where an Administrator sets up TOTP before reaching the admin area, at their first sign-in or after a reset. */
export default async function TotpSetupPage() {
  await requireAdministrator({ settingUpTotp: true });
  return (
    <div className="flex flex-col gap-4">
      <TotpSetupForm />
      <SignOutButton />
    </div>
  );
}

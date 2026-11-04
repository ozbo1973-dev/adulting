import Link from "next/link";
import { FormMessage } from "@/components/forms/form-message";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";

export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  // Better Auth redirects here with ?token=… from a valid emailed link, or ?error=INVALID_TOKEN.
  const { token } = await searchParams;
  if (typeof token !== "string") {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Link expired</h2>
        <FormMessage tone="error">This reset link is invalid or has expired.</FormMessage>
        <Link href="/forgot-password" className="text-sm underline-offset-4 hover:underline">
          Request a new link
        </Link>
      </div>
    );
  }
  return <ResetPasswordForm token={token} />;
}

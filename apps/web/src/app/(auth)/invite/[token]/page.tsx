import { describeInvite } from "@adulting/api";
import Link from "next/link";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { FormMessage } from "@/components/forms/form-message";
import { AcceptInvite } from "@/components/settings/accept-invite";
import { NotDuringSupportAccess } from "@/components/settings/not-during-support-access";
import { buttonVariants } from "@/components/ui/button";
import { getDb } from "@/server/db";
import { getSession, viewingAs } from "@/server/session";

export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const session = await getSession();
  const view = await describeInvite(getDb(), token, session?.user);
  const query = `?invite=${encodeURIComponent(token)}`;

  switch (view.status) {
    case "unusable":
      return (
        <div className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">Invite no longer works</h2>
          <FormMessage tone="error">
            This invite has expired, been cancelled or already been used. Ask for a new one.
          </FormMessage>
        </div>
      );
    case "sign_in":
      return (
        <div className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">Join {view.ownerName}&apos;s Household</h2>
          <p className="text-sm text-muted-foreground">
            This invite is for {view.email}. Sign in, or create an account, with that email to accept it.
          </p>
          <Link href={`/sign-in${query}`} className={buttonVariants()}>
            Sign in
          </Link>
          <Link href={`/sign-up${query}`} className={buttonVariants({ variant: "outline" })}>
            Create an account
          </Link>
        </div>
      );
    case "wrong_email":
      return (
        <div className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">Wrong account</h2>
          <FormMessage tone="error">This invite is for {view.email}. Sign in with that email to accept it.</FormMessage>
          <SignOutButton />
        </div>
      );
    case "unverified":
      return (
        <div className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">Verify your email</h2>
          <FormMessage tone="error">Verify {view.email} before accepting this invite.</FormMessage>
        </div>
      );
    case "has_partners":
      return (
        <div className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">You have Partners</h2>
          <FormMessage tone="error">
            You can&apos;t join {view.ownerName}&apos;s Household while you have Partners in your own. Hand it over or
            remove them first.
          </FormMessage>
        </div>
      );
    case "ready":
      // Joining moves the user out of their Household, which an Administrator using Support Access can't.
      if (session && viewingAs(session)) {
        return (
          <div className="flex flex-col gap-4">
            <h2 className="text-lg font-semibold">Join {view.ownerName}&apos;s Household</h2>
            <NotDuringSupportAccess what="accept an invite to another Household" />
          </div>
        );
      }
      return <AcceptInvite token={token} ownerName={view.ownerName} warning={view.warning} />;
  }
}

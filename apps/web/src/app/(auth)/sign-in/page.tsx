import { SignInForm } from "@/components/auth/sign-in-form";
import { SocialSignIn } from "@/components/auth/social-sign-in";
import { signInErrorMessage } from "@/lib/social-providers";
import { getSocialProviders } from "@/server/auth";
import { signInDestination } from "@/lib/sign-in-destination";
import { redirectIfSignedIn } from "@/server/session";

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  await redirectIfSignedIn();
  const { reset, error, invite, next } = await searchParams;
  const destination = signInDestination(invite, next);
  return (
    <SignInForm
      notice={reset === "done" ? "Password updated. Sign in with your new password." : undefined}
      initialError={signInErrorMessage(typeof error === "string" ? error : undefined)}
      socialSignIn={<SocialSignIn providers={getSocialProviders()} destination={destination} />}
      destination={destination}
    />
  );
}

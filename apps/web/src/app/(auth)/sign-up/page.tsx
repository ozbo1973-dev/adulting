import { SignUpForm } from "@/components/auth/sign-up-form";
import { SocialSignIn } from "@/components/auth/social-sign-in";
import { getSocialProviders } from "@/server/auth";
import { signInDestination } from "@/lib/sign-in-destination";
import { redirectIfSignedIn } from "@/server/session";

export default async function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  await redirectIfSignedIn();
  const { invite, next } = await searchParams;
  const destination = signInDestination(invite, next);
  return (
    <SignUpForm
      destination={destination}
      socialSignIn={<SocialSignIn providers={getSocialProviders()} destination={destination} />}
    />
  );
}

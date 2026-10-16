import { SignUpForm } from "@/components/auth/sign-up-form";
import { SocialSignIn } from "@/components/auth/social-sign-in";
import { getSocialProviders } from "@/server/auth";
import { redirectIfSignedIn } from "@/server/session";

export default async function SignUpPage() {
  await redirectIfSignedIn();
  return <SignUpForm socialSignIn={<SocialSignIn providers={getSocialProviders()} />} />;
}

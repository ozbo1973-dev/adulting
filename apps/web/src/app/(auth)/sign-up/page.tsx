import { SignUpForm } from "@/components/auth/sign-up-form";
import { redirectIfSignedIn } from "@/server/session";

export default async function SignUpPage() {
  await redirectIfSignedIn();
  return <SignUpForm />;
}

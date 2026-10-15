import { SignInForm } from "@/components/auth/sign-in-form";
import { redirectIfSignedIn } from "@/server/session";

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  await redirectIfSignedIn();
  const { reset } = await searchParams;
  return <SignInForm notice={reset === "done" ? "Password updated. Sign in with your new password." : undefined} />;
}

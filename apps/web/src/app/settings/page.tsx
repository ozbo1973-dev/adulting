import { getPreferences, listSignInMethods } from "@adulting/api";
import Link from "next/link";
import { DefaultTimeZone } from "@/components/profile/default-time-zone";
import { PreferencesForm } from "@/components/profile/preferences-form";
import { ProfileForm } from "@/components/profile/profile-form";
import { SignInMethods } from "@/components/settings/sign-in-methods";
import { ThemeToggle } from "@/components/theme-toggle";
import { connectErrorMessage } from "@/lib/social-providers";
import { getSocialProviders } from "@/server/auth";
import { getDb } from "@/server/db";
import { getServerEnv } from "@/server/env";
import { requireSession } from "@/server/session";

export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const { user } = await requireSession();
  const { error } = await searchParams;
  const [methods, preferences] = await Promise.all([
    listSignInMethods(getDb(), getServerEnv().BETTER_AUTH_SECRET, user.id),
    getPreferences(getDb(), user.id),
  ]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/" className="text-sm underline-offset-4 hover:underline">
            Back to dashboard
          </Link>
        </div>
      </header>
      <DefaultTimeZone timeZone={preferences.timeZone} />
      <section className="flex flex-col gap-4 rounded-lg border bg-card p-6 text-card-foreground">
        <h2 className="text-lg font-semibold">Profile</h2>
        <ProfileForm profile={{ id: user.id, name: user.name, email: user.email }} />
      </section>
      <section className="flex flex-col gap-4 rounded-lg border bg-card p-6 text-card-foreground">
        <h2 className="text-lg font-semibold">Preferences</h2>
        {/* Keyed on the saved values so the form resets to them after a save, or once the default time zone lands. */}
        <PreferencesForm key={JSON.stringify(preferences)} preferences={preferences} />
      </section>
      <section className="flex flex-col gap-4 rounded-lg border bg-card p-6 text-card-foreground">
        <h2 className="text-lg font-semibold">Sign-in</h2>
        <SignInMethods
          methods={methods}
          providers={getSocialProviders()}
          email={user.email}
          initialError={connectErrorMessage(typeof error === "string" ? error : undefined)}
        />
      </section>
    </main>
  );
}

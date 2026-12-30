import type { Metadata } from "next";
import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";
import { Wordmark } from "@/components/wordmark";

export const metadata: Metadata = { title: "Privacy policy · Adulting" };

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** Public: what Adulting keeps, why, who processes it, and what users can do about it. */
export default function PrivacyPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <header className="flex flex-col gap-6">
        <div className="flex items-center justify-between gap-4">
          {/* "Back to Adulting" already links home, so the Wordmark here is just the brand. */}
          <Wordmark className="text-2xl" />
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link href="/" className="text-sm underline-offset-4 hover:underline">
              Back to Adulting
            </Link>
          </div>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">Privacy policy</h1>
      </header>
      <div className="flex flex-col gap-6 text-sm leading-relaxed [&_p]:text-muted-foreground [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:text-muted-foreground">
        <p>
          Adulting helps you keep your finances, vehicles and appointments in order. This policy explains what we keep
          about you, why, and what you can do about it. We don&rsquo;t sell your data, show you ads, or share your
          records with anyone except the services that run Adulting for us, listed below.
        </p>

        <Section title="Your account">
          <p>
            We keep your name, email address and a hashed password, or, if you sign in with Google or Microsoft, the
            name and email address that account shares with us. We also keep your preferences, such as your time zone
            and how you&rsquo;d like to be reminded, and the sessions that keep you signed in. Feedback you send us from
            Adulting is kept with your account and seen only by the people who run Adulting.
          </p>
        </Section>

        <Section title="Your financial data">
          <p>
            Everything in your Budget is entered by you: Collections and Accounts, Budget Months and categories,
            transactions, transfers, balance snapshots, due dates and your Baselines. Adulting never connects to your
            bank and never asks for bank credentials or full account numbers. Your records are used only to show you
            your own budget, summaries, net worth and reminders, and are visible only to you once signed in.
          </p>
        </Section>

        <Section title="Vehicles and Appointments">
          <p>
            We keep the vehicles, mileage readings, maintenance items, service records and appointments you enter, to
            work out what&rsquo;s due and to remind you.
          </p>
        </Section>

        <Section title="Google and Microsoft calendars">
          <p>
            Connecting a calendar is optional and asked for separately from signing in. If you connect one, Adulting
            uses that access only to list your calendars, so you can pick one, and to add, update and remove the
            Appointments you choose to put on it:
          </p>
          <ul>
            <li>
              Google Calendar: access to see your list of calendars, and to manage only the events Adulting creates.
            </li>
            <li>
              Outlook calendar: the permission Microsoft asks you for covers reading and changing your calendars, and
              staying connected while you&rsquo;re away; Adulting uses it only as described above.
            </li>
          </ul>
          <p>
            Adulting doesn&rsquo;t read your other events. The access tokens are stored encrypted, used only for this,
            and never shared. You can disconnect a calendar at any time from your Google or Microsoft account&rsquo;s
            security settings, or by removing its account under Sign-in in Settings; that removes it as a way to sign in
            too, so it can&rsquo;t be your only one. Adulting&rsquo;s use of information received from Google APIs
            adheres to the Google API Services User Data Policy, including its Limited Use requirements.
          </p>
        </Section>

        <Section title="Email">
          <p>
            We email you to verify your address, to reset your password, and to send the Reminders you&rsquo;ve chosen
            to get by email. You can turn Reminder emails off in Settings. We don&rsquo;t send marketing email.
          </p>
        </Section>

        <Section title="Services that run Adulting">
          <ul>
            <li>Vercel hosts the app.</li>
            <li>Neon hosts the database where your records are stored.</li>
            <li>Resend delivers our emails.</li>
            <li>Upstash QStash triggers the regular check that sends Reminders due; it sees no personal data.</li>
            <li>Google and Microsoft, only if you sign in with them or connect a calendar.</li>
          </ul>
        </Section>

        <Section title="Your choices">
          <p>
            You can view, change and delete your records in the app at any time. To have your account and everything in
            it deleted, or for any question about this policy, reply to any email from Adulting.
          </p>
        </Section>
      </div>
    </main>
  );
}

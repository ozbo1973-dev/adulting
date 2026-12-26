import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Wordmark } from "@/components/wordmark";

const areas = [
  {
    title: "Finances",
    text: "Plan each Budget Month, record transactions and transfers, keep balance snapshots of your accounts, and see the month's summary, your net worth and your year's totals.",
  },
  {
    title: "Vehicles",
    text: "Track each vehicle's mileage and maintenance, log service records, and see what's due soon or overdue.",
  },
  {
    title: "Appointments and Reminders",
    text: "Keep appointments, download them to any calendar, and get Reminders in the app and by email for appointments, bills due and maintenance.",
  },
];

/** What signed-out visitors see at `/`: what Adulting is, and the way in. */
export function Homepage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-10 px-6 py-12">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl">
          <Wordmark />
        </h1>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/sign-in" className="text-sm underline-offset-4 hover:underline">
            Sign in
          </Link>
        </div>
      </header>
      <section className="flex flex-col gap-4">
        <p className="text-3xl font-semibold tracking-tight">
          Stay organized across the important parts of adult life.
        </p>
        <p className="text-muted-foreground">
          Adulting keeps your budget, your vehicles and your appointments in one place, and reminds you before anything
          is due. You enter your own records; nothing is pulled from your bank.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href="/sign-up">Create an account</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/sign-in">Sign in</Link>
          </Button>
        </div>
      </section>
      <section aria-label="What Adulting covers" className="grid gap-4 sm:grid-cols-3">
        {areas.map((area) => (
          <div key={area.title} className="flex flex-col gap-2 rounded-lg border bg-card p-4 text-card-foreground">
            <h2 className="font-medium">{area.title}</h2>
            <p className="text-sm text-muted-foreground">{area.text}</p>
          </div>
        ))}
      </section>
      <footer className="mt-auto text-sm text-muted-foreground">
        <Link href="/privacy" className="underline-offset-4 hover:underline">
          Privacy policy
        </Link>
      </footer>
    </main>
  );
}

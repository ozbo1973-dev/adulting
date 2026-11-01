import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";

export default function AuthLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-6 py-12">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">
          <Link href="/" className="underline-offset-4 hover:underline">
            Adulting
          </Link>
        </h1>
        <ThemeToggle />
      </header>
      <section className="rounded-lg border bg-card p-6 text-card-foreground">{children}</section>
      <footer className="text-center text-sm text-muted-foreground">
        <Link href="/privacy" className="underline-offset-4 hover:underline">
          Privacy policy
        </Link>
      </footer>
    </main>
  );
}

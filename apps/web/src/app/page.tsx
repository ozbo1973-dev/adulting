import { HealthStatus } from "@/components/health-status";
import { ThemeToggle } from "@/components/theme-toggle";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-6 py-12">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Adulting</h1>
        <ThemeToggle />
      </header>
      <section className="rounded-lg border bg-card p-6 text-card-foreground">
        <HealthStatus />
      </section>
    </main>
  );
}

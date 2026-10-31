import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { Suspense } from "react";
import { PaletteSwitcher } from "@/components/prototype/palette-switcher";
import { PrototypeShell } from "@/components/prototype/prototype-shell";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";
import "@/components/prototype/palettes.css";

// PROTOTYPE (#69): Inter, the sidebar shell and the palette switcher are prototype-only wiring.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "Adulting",
  description: "Stay organized across the important parts of adult life.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-palette="teal" className={inter.variable} suppressHydrationWarning>
      <body className="min-h-dvh antialiased tabular-nums" style={{ fontFamily: "var(--font-inter)" }}>
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <PrototypeShell>{children}</PrototypeShell>
          <Suspense>
            <PaletteSwitcher />
          </Suspense>
        </ThemeProvider>
      </body>
    </html>
  );
}

import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import Link from "next/link";
import "./globals.css";
import { BRAND } from "@/lib/brand";

const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-serif" });
const sans = Geist({ subsets: ["latin"], variable: "--font-geist" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });

export const metadata: Metadata = {
  title: `${BRAND.name} — ${BRAND.tagline}`,
  description: "A stylist-grade haircut consultation for men: face and head shape analysis, the cuts that suit you, a barber-ready spec, and previews on your own head.",
};

export const viewport: Viewport = { themeColor: "#0b0b0c", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable} ${mono.variable}`}>
      <body className="min-h-dvh">
        <header className="sticky top-0 z-40 border-b border-line/60 bg-ink/80 backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5">
            <Link href="/" className="font-display text-2xl tracking-tight">
              {BRAND.name}
              <span className="text-brass">.</span>
            </Link>
            <nav className="flex items-center gap-5 text-sm text-mute">
              <Link href="/consultations" className="hover:text-bone">My consultations</Link>
              <Link href="/privacy" className="hover:text-bone">Privacy & data</Link>
            </nav>
          </div>
        </header>
        <main>{children}</main>
        <footer className="mx-auto mt-24 max-w-6xl border-t border-line/60 px-5 py-10 text-xs text-mute">
          <p>
            {BRAND.name} gives styling guidance, not medical advice. Measurements are proportional estimates from photos.{" "}
            <Link href="/privacy" className="underline underline-offset-4">How we handle your biometric data</Link>.
          </p>
        </footer>
      </body>
    </html>
  );
}

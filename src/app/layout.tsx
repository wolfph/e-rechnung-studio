import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
  title: 'E-Rechnung Studio',
  description: 'XRechnung & ZUGFeRD erstellen, validieren und anzeigen — vollständig webbasiert.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: Browser-Erweiterungen injizieren Attribute
    // (z. B. Klassen) in <html>, bevor React hydratisiert — das Resultat ist
    // ein harmloser Hydration-Mismatch, der die Seite kaputt wirken lässt.
    <html lang="de" suppressHydrationWarning>
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased" suppressHydrationWarning>
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
            <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold text-white">
                eR
              </span>
              E-Rechnung Studio
            </Link>
            <nav className="flex items-center gap-1 text-sm">
              <Link
                href="/"
                className="rounded-lg px-3 py-2 font-medium text-slate-700 transition hover:bg-slate-100"
              >
                Rechnung erstellen
              </Link>
              <Link
                href="/stapelpruefung"
                className="rounded-lg px-3 py-2 font-medium text-slate-700 transition hover:bg-slate-100"
              >
                Stapelprüfung
              </Link>
              <Link
                href="/viewer"
                className="rounded-lg px-3 py-2 font-medium text-slate-700 transition hover:bg-slate-100"
              >
                Viewer
              </Link>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">{children}</main>
        <footer className="border-t border-slate-200 bg-white py-4">
          <p className="mx-auto max-w-7xl px-4 text-center text-xs text-slate-400 sm:px-6">
            XRechnung 3.0 (UBL 2.1 & CII) · ZUGFeRD-kompatibles CII · Validierung gegen EN 16931
            XSD + offizielle KO-SIT Schematron-Regeln
          </p>
        </footer>
      </body>
    </html>
  );
}

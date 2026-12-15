import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { SpeedInsights } from '@vercel/speed-insights/next';
import '../src/styles/globals.css';
import '../src/styles/tokens.css';
import '../src/features/marketing/tokens.css';
import '../src/features/marketing/landing.css';
import { Providers } from './providers';

// Self-hosted so every environment (local, CI, browser) resolves the same
// metrics. Relying on an installed "Inter" made visual baselines host-dependent.
const sans = localFont({
  src: '../src/styles/fonts/Inter-latin.woff2',
  display: 'swap',
  variable: '--font-sans',
});

const mono = localFont({
  src: '../src/styles/fonts/JetBrainsMono-latin.woff2',
  display: 'swap',
  variable: '--font-mono',
});

// Deployment host when one is injected, so social cards resolve absolute URLs.
// Locally there is none, and Next falls back to localhost.
const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : 'http://localhost:3000');

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: 'Hopper · CI failure diagnosis for GitHub Actions',
  description:
    'Hopper turns a failed GitHub Actions run into a root cause, the log lines that prove it, and a suggested fix, posted as one sticky pull request comment.',
  icons: {
    icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }],
  },
  openGraph: {
    type: 'website',
    siteName: 'Hopper',
    title: 'Hopper · CI failure diagnosis for GitHub Actions',
    description:
      'A root cause, the evidence, and a suggested fix in one sticky pull request comment. Signed webhooks, scrubbed logs, SHA-256 fingerprints.',
    images: [
      {
        url: '/brand/og.png',
        width: 1200,
        height: 630,
        alt: 'Hopper: read the diagnosis, not the log.',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Hopper · CI failure diagnosis for GitHub Actions',
    description:
      'A root cause, the evidence, and a suggested fix in one sticky pull request comment.',
    images: ['/brand/og.png'],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`dark ${sans.variable} ${mono.variable}`}>
      <head />
      <body className="bg-canvas font-sans text-ink antialiased">
        <Providers>{children}</Providers>
        {/* Vercel injects the insights script at the edge; skip elsewhere so local/self-hosted runs do not request a 404. */}
        {process.env.VERCEL === '1' || process.env.NEXT_PUBLIC_VERCEL_ENV ? <SpeedInsights /> : null}
      </body>
    </html>
  );
}

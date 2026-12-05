import type { Metadata } from 'next';
import localFont from 'next/font/local';
import '../src/styles/globals.css';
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

export const metadata: Metadata = {
  title: 'Hopper — Next-Generation CI/CD Failure Diagnosis',
  description: 'Understand every failure. Move your development forward with Hopper CI/CD diagnosis.',
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon.ico' },
    ],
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
      <body className="bg-neutral-950 text-neutral-100 antialiased font-sans">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

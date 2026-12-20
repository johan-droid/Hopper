'use client';

import type { ReactNode } from 'react';

interface BentoCardProps {
  children: ReactNode;
  className?: string;
}

/**
 * Shared flush Bento tile shell used by all 7 tiles in BentoFeaturesSection.
 * Guarantees identical radius, border, sheen, and hover behavior.
 */
export function BentoCard({ children, className }: BentoCardProps) {
  const classes = [
    'group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--lp-border)] bg-[var(--lp-surface)] p-6 sm:p-7 transition-colors duration-200 hover:border-[var(--lp-border-strong)] hover:bg-[var(--lp-surface-hover)] shadow-[inset_0_1px_0_0_var(--lp-sheen)]',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div data-bento-tile="" className={classes}>
      {children}
    </div>
  );
}

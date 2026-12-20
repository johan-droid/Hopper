/* BentoCard.tsx — shared flush Bento tile container
   Used by all 7 tiles in the BentoFeaturesSection.
   Guarantees identical radius, border, sheen, and hover behavior.
*/
'use client';

// @jsx jsx
// @jsxRuntime automatic

import { ReactNode } from 'react';

/**
 * Every Bento tile MUST use this exact outer shell so alignment, radius,
 * borders, and sheen match 100% across the grid.
 */
export function BentoCard({ children }: { children: ReactNode }) {
  return (
    <div
      className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--lp-border)] bg-[var(--lp-surface)] p-6 sm:p-7 transition-colors duration-200 hover:border-[var(--lp-border-strong)] hover:bg-[var(--lp-surface-hover)] shadow-[inset_0_1px_0_0_var(--lp-sheen)]"
    >
      {children}
    </div>
  );
}
'use client';

/* SectionTitle — reusable section header with eyebrow, headline, and subtitle.
   Consistent spacing and token usage across the landing page.
*/
export function SectionTitle({ eyebrow, headline, subtitle }: { eyebrow: string; headline: string; subtitle: string }) {
  return (
    <div className="max-w-2xl text-center">
      <p
        className="text-[11px] font-mono font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]"
      >
        {eyebrow}
      </p>
      <h2
        className="mt-3 text-2xl sm:text-3xl lg:text-[2.25rem] font-semibold tracking-[-0.03em] leading-[1.14] text-[var(--lp-text)]"
      >
        {headline}
      </h2>
      <p
        className="mt-4 text-sm sm:text-base text-[var(--lp-text-secondary)] max-w-xl mx-auto"
      >
        {subtitle}
      </p>
    </div>
  );
}
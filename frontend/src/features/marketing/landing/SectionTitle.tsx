'use client';

interface SectionTitleProps {
  eyebrow: string;
  headline: string;
  subtitle: string;
  align?: 'left' | 'center';
}

export function SectionTitle({
  eyebrow,
  headline,
  subtitle,
  align = 'left',
}: SectionTitleProps) {
  const isCentered = align === 'center';
  return (
    <div className={isCentered ? 'mx-auto max-w-2xl text-center' : 'max-w-2xl text-left'}>
      <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--lp-text-muted)]">
        {eyebrow}
      </p>
      <h2 className="mt-3 text-balance text-[clamp(1.625rem,1.25rem+1.4vw,2.375rem)] font-semibold tracking-[-0.03em] leading-[1.12] text-[var(--lp-text)]">
        {headline}
      </h2>
      <p
        className={`mt-3.5 text-[15px] leading-[1.6] text-[var(--lp-text-secondary)] ${
          isCentered ? 'mx-auto max-w-[56ch]' : 'max-w-[58ch]'
        }`}
      >
        {subtitle}
      </p>
    </div>
  );
}

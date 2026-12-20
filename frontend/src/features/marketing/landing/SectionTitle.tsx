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
      <p className="text-[11px] font-mono font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]">
        {eyebrow}
      </p>
      <h2 className="mt-3 text-2xl sm:text-3xl lg:text-[2.25rem] font-semibold tracking-[-0.03em] leading-[1.14] text-[var(--lp-text)]">
        {headline}
      </h2>
      <p
        className={`mt-4 text-sm sm:text-[1rem] leading-[1.6] text-[var(--lp-text-secondary)] ${
          isCentered ? 'mx-auto max-w-xl' : 'max-w-2xl'
        }`}
      >
        {subtitle}
      </p>
    </div>
  );
}

'use client';


/* FinalCtaSection — single spacious centered frame with one crisp top
   1px accent hairline. No loud gradients, no floating orbs. */

export function FinalCtaSection() {
  return (
    <section
      className="rounded-2xl border border-[var(--lp-border)] bg-[var(--lp-surface)] px-6 py-14 sm:px-14 sm:py-20 text-center relative overflow-hidden"
    >
      {/* One crisp top 1px accent hairline */}
      <div
        className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[var(--lp-accent)]/60 to-transparent"
      />

      <h2
        className="text-2xl sm:text-4xl font-semibold tracking-[-0.03em] max-w-2xl mx-auto"
      >
        Stop scrolling through ten thousand lines of red CI logs.
      </h2>

      <p
        className="mt-4 text-sm sm:text-base text-[var(--lp-text-secondary)] max-w-xl mx-auto"
      >
        Connect your GitHub repositories in under a minute, or drop a failing CI
        log into the sandbox right now.
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <a
          href="/login"
          className="h-11 px-6 rounded-xl bg-[var(--lp-accent)] text-[var(--lp-accent-fg)] hover:bg-[var(--lp-accent-hover)] font-semibold text-sm inline-flex items-center gap-2"
        >
          <span className="sr-only">Get started with GitHub</span>
          Get started with GitHub
        </a>
        <a
          href="#inspector-preview"
          className="h-11 px-6 rounded-xl border border-[var(--lp-border)] bg-[var(--lp-surface)] hover:border-[var(--lp-border-strong)] font-medium text-sm"
        >
          Open Log Sandbox
        </a>
      </div>
    </section>
  );
}
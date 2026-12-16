import type { SVGProps } from 'react';

export type MarkVariant = 'light' | 'dark' | 'mono' | 'mono-dark';

const PALETTE: Record<
  MarkVariant,
  {
    body: string;
    head: string;
    femur: string;
    stripe: string;
    accent: string;
    eye: string;
    eyeLight: string;
    mandible: string;
  }
> = {
  light: {
    body: 'rgb(var(--lh-fern))',
    head: 'rgb(var(--lh-moss))',
    femur: 'rgb(var(--lh-moss))',
    stripe: 'rgb(var(--lh-moss))',
    accent: 'rgb(var(--lh-lime))',
    eye: 'rgb(var(--lh-ink))',
    eyeLight: 'rgb(var(--lh-paper))',
    mandible: 'rgb(var(--lh-ink))',
  },
  dark: {
    body: 'rgb(var(--lh-lime-2))',
    head: 'rgb(var(--lh-lime))',
    femur: 'rgb(var(--lh-lime))',
    stripe: 'rgb(var(--lh-moss))',
    accent: 'rgb(var(--lh-paper-dim))',
    eye: 'rgb(var(--lh-fern))',
    eyeLight: 'rgb(var(--lh-paper-dim))',
    mandible: 'rgb(var(--lh-fern))',
  },
  mono: {
    body: 'currentColor',
    head: 'currentColor',
    femur: 'currentColor',
    stripe: 'currentColor',
    accent: 'currentColor',
    eye: 'currentColor',
    eyeLight: 'transparent',
    mandible: 'currentColor',
  },
  'mono-dark': {
    body: 'currentColor',
    head: 'currentColor',
    femur: 'currentColor',
    stripe: 'currentColor',
    accent: 'currentColor',
    eye: 'currentColor',
    eyeLight: 'transparent',
    mandible: 'currentColor',
  },
};

type HopperMarkProps = Omit<SVGProps<SVGSVGElement>, 'viewBox'> & {
  variant?: MarkVariant;
  /** When given, the mark is labelled; otherwise it is decorative. */
  title?: string;
};

/**
 * The grasshopper mark, drawn on a 32 x 22 pixel grid. Every edge is
 * axis-aligned so `crispEdges` renders it without anti-aliased blur at any
 * integer size.
 */
export function HopperMark({
  variant = 'light',
  title,
  className,
  ...props
}: HopperMarkProps) {
  const c = PALETTE[variant];
  return (
    <svg
      viewBox="3 1 29 18"
      shapeRendering="crispEdges"
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
      {...props}
    >
      {title ? <title>{title}</title> : null}
      {/* antennae, forward and up */}
      <polygon points="22,7 23,7 29,2 28,2" fill={c.body} />
      <polygon points="24,7 25,7 31,3 30,3" fill={c.body} />
      {/* abdomen */}
      <polygon points="5,11 13,11 14,12 14,14 12,15 5,15 4,14 4,12" fill={c.body} />
      <polygon points="6,11 13,11 14,12 13,12 6,12 5,12" fill={c.accent} />
      <rect x="7" y="12" width="1" height="3" fill={c.stripe} />
      <rect x="10" y="12" width="1" height="3" fill={c.stripe} />
      {/* thorax and hind leg */}
      <rect x="12" y="10" width="6" height="5" fill={c.body} />
      <polygon points="17,10 17,8 13,6 9,6 9,8 12,9 15,10" fill={c.femur} />
      <rect x="9" y="6" width="2" height="2" fill={c.accent} />
      <polygon points="9,8 11,8 10,17 8,17" fill={c.femur} />
      <rect x="6" y="17" width="5" height="1" fill={c.mandible} />
      {/* head */}
      <polygon points="19,7 22,7 24,9 24,13 22,15 18,15 18,9" fill={c.head} />
      <rect x="21" y="9" width="2" height="2" fill={c.eye} />
      <rect x="21" y="9" width="1" height="1" fill={c.eyeLight} />
      <rect x="24" y="12" width="1" height="2" fill={c.mandible} />
      {/* front legs */}
      <rect x="15" y="15" width="1" height="2" fill={c.body} />
      <rect x="14" y="17" width="3" height="1" fill={c.mandible} />
      <rect x="17" y="15" width="1" height="2" fill={c.body} />
      <rect x="17" y="17" width="3" height="1" fill={c.mandible} />
    </svg>
  );
}

/**
 * A compact head badge for small placements (navigation, favicons): at 16-32
 * pixels the full body collapses into a blob, so the mark becomes the head.
 */
export function HopperBadge({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {title ? <title>{title}</title> : null}
      <rect width="16" height="16" fill="rgb(var(--lh-fern))" />
      <polygon points="8,6 9,6 14,1 13,1" fill="rgb(var(--lh-lime))" />
      <polygon points="10,6 11,6 15,2 14,2" fill="rgb(var(--lh-lime))" />
      <polygon points="5,5 10,5 12,7 12,11 10,13 4,13 3,11 3,7" fill="rgb(var(--lh-moss))" />
      <polygon points="5,5 10,5 12,7 11,7 6,6 5,6" fill="rgb(var(--lh-lime))" />
      <rect x="8" y="8" width="2" height="2" fill="rgb(var(--lh-ink))" />
      <rect x="8" y="8" width="1" height="1" fill="rgb(var(--lh-paper))" />
      <rect x="12" y="11" width="1" height="2" fill="rgb(var(--lh-ink))" />
    </svg>
  );
}

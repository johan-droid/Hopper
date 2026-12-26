import React from 'react';
import { cn } from '../../lib/cn';
import { AlertCircle, Check, Copy, Loader2, RefreshCw, Search } from 'lucide-react';
import { ClickPulseOverlay, useClickPulse } from './MotionPrimitives';

/* -------------------------------------------------------------------------- */
/* Buttons                                                                    */
/* -------------------------------------------------------------------------- */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md';

/*
 * Primary actions carry a 1px inner highlight so the button reads as a lit
 * object rather than a flat rectangle; secondary and ghost stay quiet so the
 * primary action is never in competition with its neighbours.
 */
const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'hop-hard-shadow border border-action bg-action text-action-contrast hover:border-action-hover hover:bg-action-hover disabled:border-action/40 disabled:bg-action/50 disabled:shadow-none',
  secondary:
    'border border-hairline bg-raised text-ink hover:border-ink-muted/50 hover:bg-overlay disabled:text-ink-muted',
  ghost: 'text-ink-secondary hover:bg-overlay/70 hover:text-ink disabled:text-ink-muted',
  danger:
    'border border-danger/70 bg-danger text-canvas hover:bg-danger/90 disabled:border-danger/30 disabled:bg-danger/50',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-7 px-2.5 text-xs gap-1.5',
  md: 'h-9 px-3.5 text-sm gap-2',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'secondary', size = 'md', loading, children, disabled, onPointerDown, ...props },
  ref
) {
  const { pulses, triggerPulse, removePulse } = useClickPulse();

  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      onPointerDown={(event) => {
        if (!disabled && !loading) triggerPulse(event);
        onPointerDown?.(event);
      }}
      className={cn(
        'hp-press inline-flex items-center justify-center rounded-md font-medium',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hp-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
        'disabled:cursor-not-allowed disabled:transform-none',
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        className
      )}
      {...props}
    >
      <ClickPulseOverlay pulses={pulses} onDone={removePulse} />
      {loading ? (
        <Loader2 className="hp-icon-pop h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden />
      ) : null}
      {children}
    </button>
  );
});

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  size?: 'sm' | 'md';
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { className, label, size = 'md', children, onPointerDown, disabled, ...props },
  ref
) {
  const { pulses, triggerPulse, removePulse } = useClickPulse();

  return (
    <button
      ref={ref}
      type="button"
      disabled={disabled}
      aria-label={label}
      title={label}
      onPointerDown={(event) => {
        if (!disabled) triggerPulse(event);
        onPointerDown?.(event);
      }}
      className={cn(
        'hp-press inline-flex items-center justify-center rounded-md text-ink-secondary',
        'hover:bg-overlay hover:text-ink disabled:cursor-not-allowed disabled:text-ink-muted',
        size === 'sm' ? 'h-7 w-7' : 'h-8 w-8',
        className
      )}
      {...props}
    >
      <ClickPulseOverlay pulses={pulses} onDone={removePulse} />
      {children}
    </button>
  );
});

/* -------------------------------------------------------------------------- */
/* Badges and status                                                          */
/* -------------------------------------------------------------------------- */

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

const TONE_CLASSES: Record<Tone, string> = {
  neutral: 'bg-overlay text-ink-secondary border-hairline',
  accent: 'bg-accent/10 text-accent border-accent/30',
  success: 'bg-success/10 text-success border-success/30',
  warning: 'bg-warning/10 text-warning border-warning/30',
  danger: 'bg-danger/10 text-danger border-danger/30',
  info: 'bg-info/10 text-info border-info/30',
};

export const Badge: React.FC<{
  tone?: Tone;
  children: React.ReactNode;
  className?: string;
  mono?: boolean;
}> = ({ tone = 'neutral', children, className, mono }) => (
  <span
    className={cn(
      'inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border px-2 py-0.5 text-[11px] font-medium leading-5',
      mono && 'font-mono',
      TONE_CLASSES[tone],
      className
    )}
  >
    {children}
  </span>
);

const DOT_COLORS: Record<Tone, string> = {
  neutral: 'bg-ink-muted',
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
};

export const StatusDot: React.FC<{ tone?: Tone; pulse?: boolean; className?: string }> = ({
  tone = 'neutral',
  pulse,
  className,
}) => (
  <span aria-hidden className={cn('relative inline-flex h-1.5 w-1.5 shrink-0 items-center justify-center', className)}>
    {pulse ? (
      <span
        className={cn(
          'hp-live-ping absolute inline-flex h-full w-full rounded-full opacity-75',
          DOT_COLORS[tone]
        )}
      />
    ) : null}
    <span
      className={cn(
        'relative inline-block h-1.5 w-1.5 rounded-full transition-colors duration-fast',
        DOT_COLORS[tone]
      )}
    />
  </span>
);

/* -------------------------------------------------------------------------- */
/* Surfaces                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Surface elevations. `default` is a primary panel (Layer 2), `elevated` a
 * focus panel that must read above its neighbours (Layer 3), and `glass` is
 * reserved for surfaces that float over page content (Layer 4).
 */
export type CardVariant = 'default' | 'elevated' | 'focus' | 'glass';

const CARD_VARIANTS: Record<CardVariant, string> = {
  default: 'surface rounded-lg',
  elevated: 'surface surface-elevated rounded-lg',
  focus: 'surface surface-focus rounded-lg',
  glass: 'surface-floating rounded-lg',
};

export interface CardProps extends React.HTMLAttributes<HTMLElement> {
  variant?: CardVariant;
}

export const Card: React.FC<CardProps> = ({
  className,
  variant = 'default',
  children,
  ...props
}) => (
  <section className={cn('min-w-0', CARD_VARIANTS[variant], className)} {...props}>
    {children}
  </section>
);

export const CardHeader: React.FC<{
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}> = ({ title, description, actions, className }) => (
  <div className={cn('flex flex-wrap items-start justify-between gap-3 border-b border-hairline px-5 pt-4 pb-3', className)}>
    <div className="min-w-0">
      <h2 className="text-sm font-semibold tracking-[-0.01em] text-ink">{title}</h2>
      {description ? <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">{description}</p> : null}
    </div>
    {actions ? <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{actions}</div> : null}
  </div>
);

export const PageHeader: React.FC<{
  title: string;
  /** Small editorial kicker, e.g. "Field notes / Overview". */
  eyebrow?: string;
  description?: string;
  breadcrumbs?: React.ReactNode;
  actions?: React.ReactNode;
}> = ({ title, eyebrow, description, breadcrumbs, actions }) => (
  <header className="mb-6 border-b border-hairline pb-4">
    {breadcrumbs ? <div className="mb-2.5 text-xs text-ink-muted">{breadcrumbs}</div> : null}
    {eyebrow ? (
      <p className="mb-2 flex items-center gap-2 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-ink-muted">
        <span aria-hidden className="inline-block h-1.5 w-1.5 bg-action" />
        {eyebrow}
      </p>
    ) : (
      <span aria-hidden className="mb-2 block h-1.5 w-6 bg-action" />
    )}
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[26px] font-semibold leading-[1.1] tracking-display text-ink sm:text-[32px]">
          {title}
        </h1>
        {description ? (
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-secondary">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  </header>
);

export const Divider: React.FC<{ className?: string }> = ({ className }) => (
  <hr className={cn('border-0 border-t border-hairline', className)} />
);

export const Kbd: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd className="rounded-sm border border-hairline bg-overlay px-1.5 py-0.5 font-mono text-[11px] text-ink-secondary">
    {children}
  </kbd>
);

/* -------------------------------------------------------------------------- */
/* Form controls                                                              */
/* -------------------------------------------------------------------------- */

const CONTROL_CLASSES =
  'w-full rounded-md border border-hairline bg-raised px-3 text-sm text-ink placeholder:text-ink-muted ' +
  'transition-[border-color,box-shadow] focus:border-accent focus:outline-none focus-visible:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-60';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref) {
    return <input ref={ref} className={cn(CONTROL_CLASSES, 'h-9', className)} {...props} />;
  }
);

export const SearchInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(function SearchInput({ className, ...props }, ref) {
  return (
    <div className={cn('relative', className)}>
      <Search
        className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
        aria-hidden
      />
      <input
        ref={ref}
        type="search"
        className={cn(CONTROL_CLASSES, 'h-8 pl-8 pr-2 text-xs')}
        {...props}
      />
    </div>
  );
});

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} className={cn(CONTROL_CLASSES, 'py-2 leading-relaxed', className)} {...props} />;
});

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(function Select({ className, children, ...props }, ref) {
  return (
    <select ref={ref} className={cn(CONTROL_CLASSES, 'h-9 cursor-pointer pr-8', className)} {...props}>
      {children}
    </select>
  );
});

export const Field: React.FC<{
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}> = ({ label, htmlFor, hint, error, children }) => (
  <div className="space-y-1.5">
    <label htmlFor={htmlFor} className="block text-xs font-medium text-ink-secondary">
      {label}
    </label>
    {children}
    {error ? (
      <p role="alert" className="text-xs text-danger">
        {error}
      </p>
    ) : hint ? (
      <p className="text-xs text-ink-muted">{hint}</p>
    ) : null}
  </div>
);

/* -------------------------------------------------------------------------- */
/* Feedback                                                                   */
/* -------------------------------------------------------------------------- */

export const Spinner: React.FC<{ className?: string; label?: string }> = ({
  className,
  label = 'Loading',
}) => (
  <span role="status" aria-label={label} className={cn('inline-flex items-center gap-2', className)}>
    <Loader2 className="h-4 w-4 motion-safe:animate-spin text-accent" aria-hidden />
    <span className="sr-only">{label}</span>
  </span>
);

export const Skeleton: React.FC<{ className?: string }> = ({ className }) => (
  <div className={cn('motion-safe:animate-pulse rounded-md bg-overlay', className)} aria-hidden />
);

export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}> = ({ icon, title, description, action, className }) => (
  <div className={cn('flex flex-col items-center justify-center px-6 py-14 text-center', className)}>
    {icon ? <div className="mb-3 text-ink-muted">{icon}</div> : null}
    <h3 className="text-sm font-semibold text-ink">{title}</h3>
    {description ? (
      <p className="mt-1 max-w-md text-xs leading-relaxed text-ink-secondary">{description}</p>
    ) : null}
    {action ? <div className="mt-4">{action}</div> : null}
  </div>
);

export const ErrorState: React.FC<{
  title?: string;
  message: string;
  onRetry?: () => void;
  className?: string;
}> = ({ title = 'Something went wrong', message, onRetry, className }) => (
  <div
    role="alert"
    className={cn(
      'flex flex-col items-start gap-3 rounded-lg border border-danger/30 bg-danger/5 px-5 py-4',
      className
    )}
  >
    <div className="flex items-start gap-2">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden />
      <div>
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">{message}</p>
      </div>
    </div>
    {onRetry ? (
      <Button size="sm" variant="secondary" onClick={onRetry}>
        <RefreshCw className="h-3 w-3" aria-hidden />
        Retry
      </Button>
    ) : null}
  </div>
);

export const InlineNotice: React.FC<{
  tone?: Tone;
  title?: string;
  children: React.ReactNode;
  className?: string;
}> = ({ tone = 'info', title, children, className }) => (
  <div
    className={cn(
      'rounded-md border px-4 py-3 text-xs leading-relaxed',
      (tone === 'danger' || tone === 'warning') && 'hp-alert-enter',
      TONE_CLASSES[tone],
      className
    )}
  >
    {title ? <p className="mb-0.5 font-semibold">{title}</p> : null}
    <div className="text-ink-secondary">{children}</div>
  </div>
);

/* -------------------------------------------------------------------------- */
/* Metric                                                                     */
/* -------------------------------------------------------------------------- */

const METRIC_RAIL: Record<Tone, string> = {
  neutral: 'bg-ink-muted/60',
  accent: 'brand-surface',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
};

export const MetricCard: React.FC<{
  label: string;
  value?: React.ReactNode;
  hint?: React.ReactNode;
  tone?: Tone;
  /** Optional stagger index (0..7) for entrance animation. */
  stagger?: number;
  /**
   * Set when the API cannot supply this metric. The card then reports
   * "Unavailable" instead of rendering a placeholder number.
   */
  unavailableReason?: string;
}> = ({ label, value, hint, tone = 'neutral', stagger, unavailableReason }) => (
  <div
    style={stagger !== undefined ? ({ '--stagger': stagger } as React.CSSProperties) : undefined}
    className={cn(
      'surface hp-enter relative min-w-0 overflow-hidden rounded-lg px-4 py-3.5 transition-colors duration-fast hover:border-[var(--hp-border-strong)]'
    )}
  >
    {/* Tone rail: the metric's state is readable before the label is scanned. */}
    <span aria-hidden className={cn('metric-rail', METRIC_RAIL[tone])} />
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-medium text-ink-muted">
        {label}
      </span>
      <StatusDot tone={tone} />
    </div>
    {unavailableReason ? (
      <>
        <p className="mt-2 text-sm text-ink-muted">Unavailable</p>
        <p className="mt-1 text-xs leading-snug text-ink-faint">{unavailableReason}</p>
      </>
    ) : (
      <>
        <p className="mt-2 font-mono text-[26px] font-semibold leading-none tracking-display text-ink tabular-nums">
          {value}
        </p>
        {hint ? <p className="mt-1.5 text-xs leading-snug text-ink-muted">{hint}</p> : null}
      </>
    )}
  </div>
);

/* -------------------------------------------------------------------------- */
/* Copy button                                                                */
/* -------------------------------------------------------------------------- */

function legacyCopyText(value: string): boolean {
  if (typeof document === 'undefined') return false;
  const field = document.createElement('textarea');
  field.value = value;
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
  }
}

export const CopyButton: React.FC<{
  value: string;
  label?: string;
  size?: 'sm' | 'md';
  className?: string;
}> = ({ value, label = 'Copy', size = 'sm', className }) => {
  const [status, setStatus] = React.useState<'idle' | 'copied' | 'failed'>('idle');
  const timerRef = React.useRef<number | null>(null);

  React.useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    []
  );

  const copy = async () => {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        ok = true;
      } else {
        ok = legacyCopyText(value);
      }
    } catch {
      ok = legacyCopyText(value);
    }
    setStatus(ok ? 'copied' : 'failed');
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setStatus('idle'), 2000);
  };

  const buttonLabel = status === 'copied' ? 'Copied' : status === 'failed' ? 'Copy failed' : label;

  return (
    <span className={cn('inline-flex items-center gap-1.5', className)}>
      <Button size={size} variant="ghost" type="button" onClick={copy}>
        {status === 'copied' ? (
          <Check key="check" className="hp-icon-pop h-3 w-3 text-success" aria-hidden />
        ) : status === 'failed' ? (
          <AlertCircle key="error" className="hp-icon-pop h-3 w-3 text-danger" aria-hidden />
        ) : (
          <Copy key="copy" className="h-3 w-3" aria-hidden />
        )}
        {buttonLabel}
      </Button>
      <span role="status" aria-live="polite" className="sr-only">
        {status === 'copied' ? 'Copied to clipboard' : status === 'failed' ? 'Copy failed' : ''}
      </span>
    </span>
  );
};

/* -------------------------------------------------------------------------- */
/* Branded icons (standalone replacement for deprecated Lucide brand icons)    */
/* -------------------------------------------------------------------------- */

export const GithubIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
    <path d="M9 18c-4.51 2-5-2-7-2" />
  </svg>
);

'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/cn';

/* -------------------------------------------------------------------------- */
/* 1. useClickPulse + ClickPulseOverlay                                       */
/* -------------------------------------------------------------------------- */

export interface ClickPulseItem {
  id: number;
  x: number;
  y: number;
  size: number;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function useClickPulse() {
  const [pulses, setPulses] = useState<ClickPulseItem[]>([]);
  const nextIdRef = useRef(1);

  const removePulse = useCallback((id: number) => {
    setPulses((current) => current.filter((item) => item.id !== id));
  }, []);

  const triggerPulse = useCallback((event: React.PointerEvent<HTMLElement>) => {
    if (prefersReducedMotion()) return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const size = Math.max(rect.width, rect.height, 24) * 0.9;
    const id = nextIdRef.current++;
    setPulses((current) => [...current.slice(-4), { id, x, y, size }]);
  }, []);

  return { pulses, triggerPulse, removePulse };
}

export const ClickPulseOverlay: React.FC<{
  pulses: ClickPulseItem[];
  onDone: (id: number) => void;
}> = ({ pulses, onDone }) => {
  if (pulses.length === 0) return null;
  return (
    <>
      {pulses.map((pulse) => (
        <span
          key={pulse.id}
          aria-hidden="true"
          className="hp-pulse-ring"
          style={{
            left: pulse.x,
            top: pulse.y,
            width: pulse.size,
            height: pulse.size,
          }}
          onAnimationEnd={() => onDone(pulse.id)}
        />
      ))}
    </>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. TactileButton                                                           */
/* -------------------------------------------------------------------------- */

export interface TactileButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  loading?: boolean;
  leadingIcon?: React.ReactNode;
}

export const TactileButton = React.forwardRef<HTMLButtonElement, TactileButtonProps>(
  function TactileButton(
    { className, loading, leadingIcon, children, disabled, onPointerDown, ...props },
    ref
  ) {
    const { pulses, triggerPulse, removePulse } = useClickPulse();

    const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
      if (!disabled && !loading) {
        triggerPulse(event);
      }
      onPointerDown?.(event);
    };

    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        onPointerDown={handlePointerDown}
        className={cn(
          'hp-press inline-flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hp-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--hp-bg)] disabled:cursor-not-allowed disabled:opacity-60',
          className
        )}
        {...props}
      >
        <ClickPulseOverlay pulses={pulses} onDone={removePulse} />
        {loading ? (
          <Loader2
            className="hp-icon-pop h-4 w-4 shrink-0 motion-safe:animate-spin"
            aria-hidden="true"
          />
        ) : (
          leadingIcon
        )}
        {children}
      </button>
    );
  }
);

/* -------------------------------------------------------------------------- */
/* 3. SlidingPillGroup                                                        */
/* -------------------------------------------------------------------------- */

interface PillRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SlidingPillGroupProps {
  /** Key representing the currently active item (triggers smooth glide). */
  activeKey: string | null;
  /** CSS selector matching the active child element inside the container. */
  activeSelector?: string;
  /** Visual mode: 'horizontal' pill fill or 'vertical' left rail + soft fill. */
  orientation?: 'horizontal' | 'vertical';
  className?: string;
  pillClassName?: string;
  railClassName?: string;
  children: React.ReactNode;
}

export const SlidingPillGroup: React.FC<SlidingPillGroupProps> = ({
  activeKey,
  activeSelector = '[aria-selected="true"], [aria-pressed="true"], [aria-current="page"], [data-active="true"]',
  orientation = 'horizontal',
  className,
  pillClassName,
  railClassName,
  children,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<PillRect | null>(null);
  const [ready, setReady] = useState(false);

  const measure = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(activeSelector);
    if (!activeEl) {
      setRect(null);
      return;
    }
    const cRect = container.getBoundingClientRect();
    const aRect = activeEl.getBoundingClientRect();
    if (aRect.width === 0 && aRect.height === 0) {
      setRect(null);
      return;
    }
    setRect({
      x: aRect.left - cRect.left + container.scrollLeft,
      y: aRect.top - cRect.top + container.scrollTop,
      width: aRect.width,
      height: aRect.height,
    });
  }, [activeSelector]);

  useLayoutEffect(() => {
    measure();
    const id = typeof window !== 'undefined' ? window.requestAnimationFrame(() => setReady(true)) : 0;
    return () => {
      if (id && typeof window !== 'undefined') window.cancelAnimationFrame(id);
    };
  }, [activeKey, measure]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(container);
    return () => observer.disconnect();
  }, [measure]);

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      {rect ? (
        <span
          aria-hidden="true"
          data-sliding-pill=""
          className={cn(
            'pointer-events-none absolute left-0 top-0 z-0',
            ready &&
              'transition-[transform,width,height,opacity] duration-[220ms] [transition-timing-function:var(--ease-spring)] motion-reduce:transition-none',
            orientation === 'vertical'
              ? 'rounded-md bg-[var(--hp-accent-soft)]'
              : 'rounded-md bg-[var(--hp-accent)] shadow-sm',
            pillClassName
          )}
          style={{
            transform: `translate3d(${rect.x}px, ${rect.y}px, 0)`,
            width: rect.width,
            height: rect.height,
          }}
        >
          {orientation === 'vertical' ? (
            <span
              className={cn(
                'absolute left-0 top-1/2 h-4 w-[2.5px] -translate-y-1/2 rounded-full bg-[var(--hp-accent)]',
                railClassName
              )}
            />
          ) : null}
        </span>
      ) : null}
      {children}
    </div>
  );
};

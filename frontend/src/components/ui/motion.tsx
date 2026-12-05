import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/cn';

/**
 * Shared motion durations (ms) matching CSS custom properties in globals.css.
 */
export const MOTION_DURATION = {
  instant: 120,
  fast: 150,
  dropdown: 170,
  page: 200,
  modal: 220,
  sidebar: 250,
  panel: 260,
} as const;

/**
 * Reactive hook tracking the user's `prefers-reduced-motion` OS preference.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(media.matches);
    onChange();
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

let scrollLocks = 0;
let restoreRoot: { overflow: string; paddingRight: string } | null = null;

/**
 * Locks page scroll while an overlay is mounted, compensating the scrollbar
 * gutter so locking never shifts layout. Re-entrant: stacked overlays each
 * acquire a lock and the page is restored only when the last one releases.
 */
export function useScrollLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    if (scrollLocks === 0) {
      restoreRoot = { overflow: root.style.overflow, paddingRight: root.style.paddingRight };
      const gutter = window.innerWidth - root.clientWidth;
      root.style.overflow = 'hidden';
      if (gutter > 0) root.style.paddingRight = `${gutter}px`;
    }
    scrollLocks += 1;
    return () => {
      scrollLocks = Math.max(0, scrollLocks - 1);
      if (scrollLocks === 0 && restoreRoot) {
        root.style.overflow = restoreRoot.overflow;
        root.style.paddingRight = restoreRoot.paddingRight;
        restoreRoot = null;
      }
    };
  }, [active]);
}

/**
 * One-shot in-view detection with observer cleanup. Returns a stable ref and
 * whether the element has entered the viewport at least once.
 */
export function useInViewOnce<T extends HTMLElement = HTMLElement>(options?: {
  threshold?: number;
  rootMargin?: string;
}): { ref: React.RefObject<T | null>; inView: boolean } {
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      {
        threshold: options?.threshold ?? 0.25,
        rootMargin: options?.rootMargin ?? '0px 0px -10% 0px',
      }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [options?.threshold, options?.rootMargin]);

  return { ref, inView };
}

/**
 * Manages mount/unmount lifecycle for animated overlays so exit animations
 * complete before DOM removal without blocking when reduced motion is active.
 */
export function useAnimatedPresence(
  open: boolean,
  exitDurationMs: number = MOTION_DURATION.fast
): { mounted: boolean; exiting: boolean } {
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(open);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setExiting(false);
      return;
    }
    if (!mounted) return;
    setExiting(true);
    const delay = reduced ? Math.min(exitDurationMs, 80) : exitDurationMs;
    const timer = window.setTimeout(() => {
      setMounted(false);
      setExiting(false);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [open, mounted, exitDurationMs, reduced]);

  return { mounted, exiting };
}

/**
 * Smooth CSS-Grid-based collapsible container (0fr -> 1fr) with opacity
 * transition and automatic `inert` handling when collapsed.
 */
export const MotionCollapsible: React.FC<{
  open: boolean;
  id?: string;
  className?: string;
  children: React.ReactNode;
}> = ({ open, id, className, children }) => (
  <div
    id={id}
    aria-hidden={!open}
    inert={!open ? true : undefined}
    className={cn(
      'grid transition-[grid-template-rows,opacity] duration-panel ease-standard',
      open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none',
      className
    )}
  >
    <div className="min-h-0 overflow-hidden">{children}</div>
  </div>
);

/**
 * Origin-aware floating surface for dropdowns and popovers with enter/exit
 * animation, Escape dismissal, outside-click dismissal, and focus restoration.
 */
export const MotionDropdown: React.FC<{
  open: boolean;
  onClose: () => void;
  triggerRef?: React.RefObject<HTMLElement | null>;
  origin?: 'top-right' | 'top-left' | 'bottom-left';
  role?: 'menu' | 'listbox' | 'dialog';
  ariaLabel?: string;
  id?: string;
  className?: string;
  children: React.ReactNode;
}> = ({
  open,
  onClose,
  triggerRef,
  origin = 'top-right',
  role = 'menu',
  ariaLabel,
  id,
  className,
  children,
}) => {
  const { mounted, exiting } = useAnimatedPresence(open, MOTION_DURATION.instant);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        triggerRef?.current?.focus();
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        !(triggerRef?.current && triggerRef.current.contains(target))
      ) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [open, onClose, triggerRef]);

  if (!mounted) return null;

  const originClass =
    origin === 'top-right'
      ? 'origin-top-right right-0 top-full mt-1'
      : origin === 'top-left'
        ? 'origin-top-left left-0 top-full mt-1'
        : 'origin-bottom-left left-0 bottom-full mb-1';

  return (
    <div
      ref={panelRef}
      id={id}
      role={role}
      aria-label={ariaLabel}
      className={cn(
        'absolute z-layer-floating rounded-md border border-hairline bg-raised shadow-raised',
        originClass,
        exiting ? 'dropdown-exit pointer-events-none' : 'dropdown-enter',
        className
      )}
    >
      {children}
    </div>
  );
};

/**
 * Page-level transition wrapper for route content inside AppShell.
 */
export const MotionPage: React.FC<{
  routeKey: string;
  className?: string;
  children: React.ReactNode;
}> = ({ routeKey, className, children }) => (
  <div key={routeKey} className={cn('page-enter', className)}>
    {children}
  </div>
);

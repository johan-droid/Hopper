'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, type Transition } from 'motion/react';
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
 * Calibrated Motion.dev spring presets matching Hopper's restrained developer-ops
 * interaction feel: crisp, immediate, zero floaty wobble.
 */
export const MOTION_SPRING = {
  snappy: { type: 'spring', stiffness: 540, damping: 36, mass: 0.7 } satisfies Transition,
  panel: { type: 'spring', stiffness: 420, damping: 34, mass: 0.85 } satisfies Transition,
  gentle: { type: 'spring', stiffness: 320, damping: 30, mass: 0.9 } satisfies Transition,
  page: { duration: 0.18, ease: [0.16, 1, 0.3, 1] } satisfies Transition,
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
 * Smooth CSS-Grid-based collapsible container (0fr -> 1fr) paired with GPU opacity
 * and automatic `inert` handling when collapsed.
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
 * Origin-aware floating surface backed by Motion.dev `AnimatePresence` + spring
 * transforms, preserving Escape dismissal, outside-click dismissal, and trigger
 * focus restoration.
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
  const reduced = useReducedMotion();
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

  const originClass =
    origin === 'top-right'
      ? 'origin-top-right right-0 top-full mt-1'
      : origin === 'top-left'
        ? 'origin-top-left left-0 top-full mt-1'
        : 'origin-bottom-left left-0 bottom-full mb-1';

  const yOffset = origin === 'bottom-left' ? 4 : -4;

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          ref={panelRef}
          id={id}
          role={role}
          aria-label={ariaLabel}
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: yOffset, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: yOffset * 0.7, scale: 0.97 }}
          transition={reduced ? { duration: 0.08 } : MOTION_SPRING.snappy}
          className={cn(
            'surface-floating absolute z-layer-floating rounded-lg',
            originClass,
            className
          )}
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
};

/**
 * Page-level Motion.dev transition wrapper for route content inside AppShell.
 */
export const MotionPage: React.FC<{
  routeKey: string;
  className?: string;
  children: React.ReactNode;
}> = ({ routeKey, className, children }) => {
  const reduced = useReducedMotion();
  return (
    <motion.div
      key={routeKey}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduced ? { duration: 0.1 } : MOTION_SPRING.page}
      className={className}
    >
      {children}
    </motion.div>
  );
};

/**
 * Staggered reveal container & item using Motion.dev `staggerChildren` variants.
 */
const STAGGER_CONTAINER = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.04,
      delayChildren: 0.01,
    },
  },
};

const STAGGER_ITEM = {
  hidden: { opacity: 0, y: 8, scale: 0.99 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: MOTION_SPRING.panel,
  },
};

export const MotionStaggerGroup: React.FC<{
  className?: string;
  'aria-label'?: string;
  children: React.ReactNode;
}> = ({ className, 'aria-label': ariaLabel, children }) => {
  const reduced = useReducedMotion();
  if (reduced) {
    return (
      <div className={className} aria-label={ariaLabel}>
        {children}
      </div>
    );
  }
  return (
    <motion.div
      variants={STAGGER_CONTAINER}
      initial="hidden"
      animate="visible"
      aria-label={ariaLabel}
      className={className}
    >
      {children}
    </motion.div>
  );
};

export const MotionStaggerItem: React.FC<{
  className?: string;
  children: React.ReactNode;
}> = ({ className, children }) => {
  const reduced = useReducedMotion();
  if (reduced) {
    return <div className={className}>{children}</div>;
  }
  return (
    <motion.div variants={STAGGER_ITEM} className={className}>
      {children}
    </motion.div>
  );
};

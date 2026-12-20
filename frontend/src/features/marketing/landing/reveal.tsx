'use client';


import { useEffect, useState, type ReactNode } from 'react';
import { useInViewOnce } from '../../../components/ui/motion';

type RevealProps = {
  children: ReactNode;
  /** Stagger delay in milliseconds. */
  delay?: number;
  className?: string;
  as?: 'div' | 'section' | 'li';
};

/**
 * Fades and lifts content in the first time it scrolls into view, once.
 * Server-rendered HTML is fully visible; content is only hidden after
 * hydration, so the page degrades gracefully without JavaScript.
 */
export function Reveal({ children, delay = 0, className = '', as = 'div' }: RevealProps) {
  const { ref, inView } = useInViewOnce<HTMLElement>({
    threshold: 0.1,
    rootMargin: '0px 0px -10% 0px',
  });
  const [armed, setArmed] = useState(false);

  // Hide after hydration, then let the observer reveal it. Elements already in
  // the viewport flip back to visible immediately.
  useEffect(() => setArmed(true), []);

  const Tag = as;
  return (
    <Tag
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ref={ref as any}
      data-visible={inView || !armed}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
      className={`transition-[opacity,transform] duration-reveal ease-enter data-[visible=false]:translate-y-4 data-[visible=false]:opacity-0 ${className}`}
    >
      {children}
    </Tag>
  );
}

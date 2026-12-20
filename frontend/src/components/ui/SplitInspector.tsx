import React, { useId, useState } from 'react';
import { cn } from '../../lib/cn';
import { SlidingPillGroup } from './MotionPrimitives';

type InspectorTab = 'left' | 'right';

export interface SplitInspectorProps {
  leftLabel: string;
  rightLabel: string;
  left: React.ReactNode;
  right: React.ReactNode;
  className?: string;
  initialTab?: InspectorTab;
}

/**
 * Desktop: two side-by-side panes. Mobile: accessible tabs that keep one pane
 * visible at a time without horizontal overflow.
 */
export const SplitInspector: React.FC<SplitInspectorProps> = ({
  leftLabel,
  rightLabel,
  left,
  right,
  className,
  initialTab = 'left',
}) => {
  const id = useId();
  const [tab, setTab] = useState<InspectorTab>(initialTab);
  const leftId = `${id}-evidence`;
  const rightId = `${id}-diagnosis`;

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next: InspectorTab = tab === 'left' ? 'right' : 'left';
    setTab(next);
    document.getElementById(next === 'left' ? `${id}-tab-left` : `${id}-tab-right`)?.focus();
  };

  const tabClass = (active: boolean) =>
    cn(
      'hp-press relative z-10 inline-flex min-h-8 flex-1 items-center justify-center rounded-md px-3 text-xs font-medium',
      active
        ? 'text-[var(--hp-accent-fg)]'
        : 'text-ink-secondary hover:text-ink'
    );

  return (
    <div className={cn('min-w-0', className)} data-testid="split-inspector">
      <SlidingPillGroup
        activeKey={tab}
        orientation="horizontal"
        className="mb-3 rounded-lg border border-hairline bg-inset/70 p-1 lg:hidden"
      >
        <div role="tablist" aria-label="Inspector panes" className="relative z-10 flex gap-1">
          <button
            id={`${id}-tab-left`}
            type="button"
            role="tab"
            aria-selected={tab === 'left'}
            aria-controls={leftId}
            tabIndex={tab === 'left' ? 0 : -1}
            onClick={() => setTab('left')}
            onKeyDown={onTabKeyDown}
            className={tabClass(tab === 'left')}
          >
            {leftLabel}
          </button>
          <button
            id={`${id}-tab-right`}
            type="button"
            role="tab"
            aria-selected={tab === 'right'}
            aria-controls={rightId}
            tabIndex={tab === 'right' ? 0 : -1}
            onClick={() => setTab('right')}
            onKeyDown={onTabKeyDown}
            className={tabClass(tab === 'right')}
          >
            {rightLabel}
          </button>
        </div>
      </SlidingPillGroup>

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-start">
        <div
          id={leftId}
          role="tabpanel"
          aria-labelledby={`${id}-tab-left`}
          className={cn('min-w-0', tab !== 'left' && 'hidden lg:block')}
        >
          {left}
        </div>
        <div
          id={rightId}
          role="tabpanel"
          aria-labelledby={`${id}-tab-right`}
          className={cn('min-w-0', tab !== 'right' && 'hidden lg:block')}
        >
          {right}
        </div>
      </div>
    </div>
  );
};

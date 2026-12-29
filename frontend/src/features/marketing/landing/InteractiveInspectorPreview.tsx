'use client';

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronRight, Copy, FileText, ShieldCheck } from 'lucide-react';
import { ClickPulseOverlay, SlidingPillGroup, useClickPulse } from '../../../components/ui/MotionPrimitives';
import { INSPECTOR_PRESETS, type InspectorPreset } from './landing-presets';

type CopyKind = 'prompt' | 'markdown';
type CopyStatus = {
  kind: CopyKind | null;
  state: 'idle' | 'copied' | 'error';
  message: string;
};

const PIPELINE_STAGES = [
  'Detected',
  'Grouped',
  'History',
  'Diagnosed',
  'Reported',
] as const;

function renderInlineCode(text: string) {
  return text.split(/(`[^`]+`)/g).map((part, index) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={index}
          className="rounded border border-[var(--lp-border)] bg-[var(--lp-elevated)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--lp-text)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

export function InteractiveInspectorPreview() {
  const [activeId, setActiveId] = useState<InspectorPreset['id']>('typescript');
  const [copyStatus, setCopyStatus] = useState<CopyStatus>({
    kind: null,
    state: 'idle',
    message: '',
  });
  const [pillMeasured, setPillMeasured] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const { pulses: promptPulses, triggerPulse: triggerPromptPulse, removePulse: removePromptPulse } =
    useClickPulse();
  const { pulses: mdPulses, triggerPulse: triggerMdPulse, removePulse: removeMdPulse } =
    useClickPulse();

  useLayoutEffect(() => {
    setPillMeasured(true);
  }, []);

  const activePreset =
    INSPECTOR_PRESETS.find((preset) => preset.id === activeId) ?? INSPECTOR_PRESETS[0];

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async (kind: CopyKind, text: string) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(text);
      setCopyStatus({
        kind,
        state: 'copied',
        message: 'Copied',
      });
    } catch {
      setCopyStatus({
        kind,
        state: 'error',
        message: 'Copy failed',
      });
    }
    timerRef.current = setTimeout(() => {
      setCopyStatus({ kind: null, state: 'idle', message: '' });
    }, 2500);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = INSPECTOR_PRESETS.length;
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % count;
    if (event.key === 'ArrowLeft') nextIndex = (index - 1 + count) % count;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = count - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextPreset = INSPECTOR_PRESETS[nextIndex];
    setActiveId(nextPreset.id);
    tabRefs.current[nextIndex]?.focus();
  };

  return (
    <div id="inspector-preview" className="lp-section-anchor mt-16 sm:mt-24">
      {/* Subtle section header & stage relationship */}
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--lp-text-muted)]">
            Interactive preview
          </p>
          <h2 className="mt-1.5 text-[clamp(1.25rem,1.05rem+0.6vw,1.5rem)] font-semibold tracking-[-0.025em] text-[var(--lp-text)]">
            Trace a failure from scrubbed log to diagnosis
          </h2>
        </div>

        <ol
          aria-label="Diagnostic pipeline stages"
          className="flex items-center gap-1 overflow-x-auto whitespace-nowrap font-mono text-[11px] text-[var(--lp-text-muted)]"
        >
          {PIPELINE_STAGES.map((stage, idx) => (
            <li key={stage} className="inline-flex items-center gap-1">
              <span className={stage === 'Diagnosed' ? 'text-[var(--lp-text)]' : ''}>
                {stage}
              </span>
              {idx < PIPELINE_STAGES.length - 1 ? (
                <ChevronRight className="h-3 w-3 shrink-0 opacity-50" aria-hidden="true" />
              ) : null}
            </li>
          ))}
        </ol>
      </div>

      <div className="lp-window-shadow overflow-hidden rounded-xl border border-[var(--lp-border)] bg-[var(--lp-surface)]">
        {/* Window Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--lp-border)] bg-[var(--lp-elevated)]/50 px-4 py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="truncate font-mono text-xs text-[var(--lp-text-secondary)]">
              hopper / split-inspector
            </span>
            <span className="hidden sm:inline font-mono text-[11px] text-[var(--lp-text-muted)]">
              · synthetic sample
            </span>
          </div>

          <SlidingPillGroup
            activeKey={activePreset.id}
            orientation="horizontal"
            pillClassName="rounded-[5px] bg-[var(--lp-surface)] shadow-sm ring-1 ring-[var(--lp-border-strong)]"
            className="rounded-md border border-[var(--lp-border)] bg-[var(--lp-elevated)]/80 p-0.5"
          >
            <div
              role="tablist"
              aria-label="CI failure preset examples"
              className="relative z-10 flex flex-wrap items-center gap-0.5"
            >
              {INSPECTOR_PRESETS.map((preset, index) => {
                const isSelected = preset.id === activePreset.id;
                return (
                  <button
                    key={preset.id}
                    ref={(el) => {
                      tabRefs.current[index] = el;
                    }}
                    id={`inspector-tab-${preset.id}`}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    aria-controls={`inspector-panel-${preset.id}`}
                    tabIndex={isSelected ? 0 : -1}
                    onClick={() => setActiveId(preset.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, index)}
                    className={`hp-press min-h-[28px] rounded-[5px] px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                      isSelected
                        ? `text-[var(--lp-text)] ${pillMeasured ? '' : 'bg-[var(--lp-surface)] shadow-sm ring-1 ring-[var(--lp-border-strong)]'}`
                        : 'text-[var(--lp-text-muted)] hover:text-[var(--lp-text)]'
                    }`}
                  >
                    {preset.tabLabel}
                  </button>
                );
              })}
            </div>
          </SlidingPillGroup>
        </div>

        {/* Split Body */}
        <div
          key={activePreset.id}
          id={`inspector-panel-${activePreset.id}`}
          role="tabpanel"
          aria-labelledby={`inspector-tab-${activePreset.id}`}
          className="hp-enter grid grid-cols-1 lg:grid-cols-12"
        >
          {/* Left Log Pane (always dark for legibility in both themes) */}
          <div className="lp-terminal-surface flex min-w-0 flex-col justify-between border-b border-[var(--lp-border)] p-5 sm:p-6 lg:col-span-6 lg:border-b-0 lg:border-r">
            <div>
              <div className="mb-4 flex items-center justify-between gap-2 font-mono text-[11px]">
                <span className="uppercase tracking-[0.12em] text-[#A1A1AA]">
                  Scrubbed log excerpt
                </span>
                <span className="rounded border border-[#F43F5E]/28 bg-[#F43F5E]/12 px-2 py-0.5 text-[11px] text-[#FDA4AF]">
                  {activePreset.exitCodeLabel}
                </span>
              </div>

              <pre
                tabIndex={0}
                role="region"
                aria-label="Scrubbed CI log excerpt"
                className="overflow-x-auto font-mono text-[12px] sm:text-[12.5px] leading-[1.75] text-[#E4E4E7]"
              >
                <code>
                  {activePreset.logLines.map((line) => {
                    const isError = line.tone === 'error';
                    return (
                      <span
                        key={line.lineNumber}
                        className={`flex items-start gap-3 px-2 py-0.5 ${
                          isError
                            ? 'border-l-2 border-[#FB7185] bg-[#F43F5E]/10 text-[#FECDD3]'
                            : 'border-l-2 border-transparent'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="w-7 shrink-0 select-none text-right text-[#8B8B99]"
                        >
                          {line.lineNumber}
                        </span>
                        <span className="whitespace-pre">
                          {line.text}
                          {line.redactedToken ? (
                            <span className="ml-0.5 inline-flex items-center rounded border border-[#10B981]/30 bg-[#10B981]/12 px-1.5 py-0 text-[#6EE7B7]">
                              {line.redactedToken}
                            </span>
                          ) : null}
                        </span>
                      </span>
                    );
                  })}
                </code>
              </pre>
            </div>

            <div className="mt-5 pt-3 border-t border-white/10 flex items-center">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#A1A1AA]">
                <ShieldCheck
                  className={`h-3.5 w-3.5 shrink-0 ${
                    activePreset.redactionTone === 'emerald' ? 'text-[#34D399]' : 'text-[#8B8B99]'
                  }`}
                  aria-hidden="true"
                />
                {activePreset.redactionNotice}
              </span>
            </div>
          </div>

          {/* Right Diagnosis Pane */}
          <div className="flex min-w-0 flex-col justify-between gap-5 bg-[var(--lp-surface)] p-5 sm:p-6 lg:col-span-6">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--lp-border)]">
                <span className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--lp-text-muted)]">
                  Diagnosis
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {activePreset.badges.map((badge) => (
                    <span
                      key={badge.label}
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${
                        badge.tone === 'emerald'
                          ? 'border-[var(--lp-border)] bg-[var(--lp-elevated)] text-[var(--lp-text-secondary)]'
                          : 'border-[var(--lp-warn-border)] bg-[var(--lp-warn-soft)] text-[var(--lp-warn-text)]'
                      }`}
                    >
                      {badge.label}
                    </span>
                  ))}
                </div>
              </div>

              {activePreset.fallbackNote ? (
                <p className="rounded-md border border-[var(--lp-warn-border)] bg-[var(--lp-warn-soft)] px-3 py-2 font-mono text-xs text-[var(--lp-warn-text)]">
                  {activePreset.fallbackNote}
                </p>
              ) : null}

              <div>
                <p className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--lp-text-muted)]">
                  Root cause
                </p>
                <p className="mt-1.5 text-sm leading-[1.6] text-[var(--lp-text)]">
                  {renderInlineCode(activePreset.rootCause)}
                </p>
              </div>

              <div>
                <p className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--lp-text-muted)]">
                  Cited evidence
                </p>
                <ul className="mt-1.5 divide-y divide-[var(--lp-border)] rounded-md border border-[var(--lp-border)] bg-[var(--lp-elevated)]/45 font-mono text-xs text-[var(--lp-text-secondary)]">
                  {activePreset.citedEvidence.map((item) => (
                    <li key={item} className="px-3 py-2 break-words">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <p className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--lp-text-muted)]">
                  Suggested next check
                </p>
                <p className="mt-1.5 text-sm leading-[1.6] text-[var(--lp-text-secondary)]">
                  {renderInlineCode(activePreset.suggestedFix)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-[var(--lp-border)]">
              <button
                type="button"
                onPointerDown={triggerPromptPulse}
                onClick={() => handleCopy('prompt', activePreset.fixPrompt)}
                className="hp-press inline-flex h-9 items-center gap-2 rounded-md bg-[var(--lp-accent)] px-3.5 text-xs font-medium text-[var(--lp-accent-fg)] hover:bg-[var(--lp-accent-hover)]"
              >
                <ClickPulseOverlay pulses={promptPulses} onDone={removePromptPulse} />
                {copyStatus.kind === 'prompt' && copyStatus.state === 'copied' ? (
                  <Check key="copied" className="hp-icon-pop h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copyStatus.kind === 'prompt' && copyStatus.state !== 'idle'
                  ? copyStatus.message
                  : 'Copy Fix Prompt'}
              </button>

              <button
                type="button"
                onPointerDown={triggerMdPulse}
                onClick={() => handleCopy('markdown', activePreset.markdownSummary)}
                className="hp-press inline-flex h-9 items-center gap-2 rounded-md border border-[var(--lp-border)] bg-[var(--lp-surface)] px-3.5 text-xs font-medium text-[var(--lp-text)] hover:border-[var(--lp-border-strong)]"
              >
                <ClickPulseOverlay pulses={mdPulses} onDone={removeMdPulse} />
                {copyStatus.kind === 'markdown' && copyStatus.state === 'copied' ? (
                  <Check
                    key="copied"
                    className="hp-icon-pop h-3.5 w-3.5 text-[var(--lp-accent-text)]"
                    aria-hidden="true"
                  />
                ) : (
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copyStatus.kind === 'markdown' && copyStatus.state !== 'idle'
                  ? copyStatus.message
                  : 'Copy Markdown'}
              </button>

              <span
                role="status"
                aria-live="polite"
                aria-atomic="true"
                className="sr-only"
              >
                {copyStatus.message}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

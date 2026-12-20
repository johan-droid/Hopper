'use client';

import React, { useLayoutEffect, useState, type KeyboardEvent } from 'react';
import { Lock, ShieldCheck, Layers } from 'lucide-react';
import { ClickPulseOverlay, SlidingPillGroup, useClickPulse } from '../../components/ui/MotionPrimitives';

interface StagePreset {
  id: 'hmac' | 'scrub' | 'diagnose';
  tabLabel: string;
  headerLabel: string;
  statusPill: string;
  lines: Array<{ num: string; text: string; tone?: 'muted' | 'accent' | 'danger' | 'warn' }>;
  caption: string;
}

const PIPELINE_STAGES: StagePreset[] = [
  {
    id: 'hmac',
    tabLabel: '1. HMAC Webhook',
    headerLabel: 'POST /api/webhooks/github',
    statusPill: 'Verified · 202 Accepted',
    lines: [
      { num: '01', text: 'x-hub-signature-256: sha256=8f2a...c41e', tone: 'muted' },
      { num: '02', text: 'verifyRawBodyHmac(req.rawBody, secret) => true', tone: 'accent' },
      { num: '03', text: 'dedupeKey: delivery-example-9041 (atomic)', tone: 'muted' },
      { num: '04', text: 'outbox.enqueue({ event: "workflow_job.completed" })', tone: 'accent' },
    ],
    caption: 'Raw-body HMAC-SHA256 verification prevents forged or replayed workflow events before ingress.',
  },
  {
    id: 'scrub',
    tabLabel: '2. Secret Scrubber',
    headerLabel: 'secret-scrubber.ts',
    statusPill: '2 tokens redacted',
    lines: [
      { num: '01', text: '- Bearer ghp_exampleTokenRedactedDemo', tone: 'danger' },
      { num: '02', text: '+ Bearer [REDACTED_GITHUB_TOKEN]', tone: 'accent' },
      { num: '03', text: '- DATABASE_URL=postgres://demo:example@db/app', tone: 'danger' },
      { num: '04', text: '+ DATABASE_URL=[REDACTED_DATABASE_URI]', tone: 'accent' },
    ],
    caption: 'Credentials, API keys, JWTs, and DB URIs are redacted locally before storage or AI prompts.',
  },
  {
    id: 'diagnose',
    tabLabel: '3. Split Diagnosis',
    headerLabel: 'split-inspector.tsx',
    statusPill: 'AI · Grounded evidence',
    lines: [
      { num: '143', text: 'src/routes/webhooks.ts(84,12): error TS2345', tone: 'danger' },
      { num: '144', text: 'Argument Buffer | undefined not assignable', tone: 'danger' },
      { num: 'FIX', text: 'Guard rawBody with 400 before createHmac()', tone: 'accent' },
      { num: 'SRC', text: 'Provenance labeled: Live AI or Heuristic Fallback', tone: 'warn' },
    ],
    caption: 'Root cause hypotheses stay visibly separated from verified log lines and provenance metadata.',
  },
];

const TRUST_PILLS = [
  { icon: Lock, label: 'HttpOnly Cookie Sessions' },
  { icon: ShieldCheck, label: 'Pre-LLM Secret Scrubbing' },
  { icon: Layers, label: 'Workspace-Scoped Isolation' },
] as const;

const StageTab: React.FC<{
  stage: StagePreset;
  selected: boolean;
  pillMeasured: boolean;
  onSelect: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void;
}> = ({ stage, selected, pillMeasured, onSelect, onKeyDown }) => {
  const { pulses, triggerPulse, removePulse } = useClickPulse();
  return (
    <button
      id={`auth-stage-tab-${stage.id}`}
      type="button"
      role="tab"
      aria-selected={selected}
      aria-controls={`auth-stage-panel-${stage.id}`}
      tabIndex={selected ? 0 : -1}
      onPointerDown={triggerPulse}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={`hp-press rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hp-accent)] ${
        selected
          ? `text-[var(--hp-accent-fg)] ${pillMeasured ? '' : 'bg-[var(--hp-accent)]'}`
          : 'text-[var(--hp-text-secondary)] hover:text-[var(--hp-text)]'
      }`}
    >
      <ClickPulseOverlay pulses={pulses} onDone={removePulse} />
      {stage.tabLabel}
    </button>
  );
};

export const AuthPipelinePreview: React.FC = () => {
  const [activeId, setActiveId] = useState<StagePreset['id']>('hmac');
  const [pillMeasured, setPillMeasured] = useState(false);
  const activeStage = PIPELINE_STAGES.find((stage) => stage.id === activeId) ?? PIPELINE_STAGES[0];

  useLayoutEffect(() => {
    setPillMeasured(true);
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = PIPELINE_STAGES.length;
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = (index + 1) % count;
    if (event.key === 'ArrowLeft') next = (index - 1 + count) % count;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = count - 1;
    if (next === null) return;
    event.preventDefault();
    const target = PIPELINE_STAGES[next];
    setActiveId(target.id);
    document.getElementById(`auth-stage-tab-${target.id}`)?.focus();
  };

  return (
    <div className="relative flex w-full max-w-xl flex-col gap-6">
      <div>
        <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-[var(--hp-accent)]">
          Live Pipeline Preview
        </p>
        <h2 className="mt-2 text-2xl font-semibold tracking-[-0.03em] text-[var(--hp-text)]">
          Inspect how Hopper processes every red build
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-[var(--hp-text-secondary)]">
          Click any stage below to see the exact verification, redaction, and diagnosis contract.
        </p>
      </div>

      {/* Sliding Pill Stage Tabs */}
      <SlidingPillGroup
        activeKey={activeId}
        orientation="horizontal"
        pillClassName="rounded-lg bg-[var(--hp-accent)]"
        className="inline-flex flex-wrap gap-1 rounded-xl border border-[var(--hp-border)] bg-[var(--hp-elevated)] p-1"
      >
        <div role="tablist" aria-label="Pipeline preview stages" className="relative z-10 flex flex-wrap gap-1">
          {PIPELINE_STAGES.map((stage, index) => (
            <StageTab
              key={stage.id}
              stage={stage}
              selected={stage.id === activeId}
              pillMeasured={pillMeasured}
              onSelect={() => setActiveId(stage.id)}
              onKeyDown={(e) => handleKeyDown(e, index)}
            />
          ))}
        </div>
      </SlidingPillGroup>

      {/* Dark Terminal Frame */}
      <div
        id={`auth-stage-panel-${activeStage.id}`}
        key={activeStage.id}
        role="tabpanel"
        aria-labelledby={`auth-stage-tab-${activeStage.id}`}
        className="hp-enter overflow-hidden rounded-2xl border border-[var(--hp-border)] shadow-[0_24px_64px_-24px_rgba(0,0,0,0.45)]"
        style={{ backgroundColor: 'var(--hp-terminal)', color: '#E4E4E7' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3 font-mono text-[11px]">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#343440]" aria-hidden="true" />
            <span className="h-2 w-2 rounded-full bg-[#343440]" aria-hidden="true" />
            <span className="h-2 w-2 rounded-full bg-[#343440]" aria-hidden="true" />
            <span className="ml-1 text-[#A1A1AA]">{activeStage.headerLabel}</span>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#10B981]/30 bg-[#10B981]/15 px-2.5 py-0.5 text-[11px] text-[#6EE7B7]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" aria-hidden="true" />
            {activeStage.statusPill}
          </span>
        </div>

        <pre className="overflow-x-auto p-5 font-mono text-[12px] leading-[1.75]">
          <code>
            {activeStage.lines.map((line) => (
              <span
                key={`${activeStage.id}-${line.num}`}
                className={`flex items-start gap-3 ${
                  line.tone === 'danger'
                    ? 'border-l-2 border-[#FB7185] bg-[#F43F5E]/10 px-2 text-[#FECDD3] -mx-2'
                    : line.tone === 'accent'
                      ? 'text-[#6EE7B7]'
                      : line.tone === 'warn'
                        ? 'text-[#FCD34D]'
                        : 'text-[#A1A1AA]'
                }`}
              >
                <span className="w-7 shrink-0 select-none text-right text-[#8B8B99]" aria-hidden="true">
                  {line.num}
                </span>
                <span className="whitespace-pre">{line.text}</span>
              </span>
            ))}
          </code>
        </pre>

        <div className="border-t border-white/10 bg-white/[0.02] px-5 py-3 text-xs leading-relaxed text-[#A1A1AA]">
          {activeStage.caption}
        </div>
      </div>

      {/* 3 Factual Footer Pills */}
      <ul className="flex flex-wrap gap-2">
        {TRUST_PILLS.map(({ icon: Icon, label }) => (
          <li
            key={label}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--hp-border)] bg-[var(--hp-surface)] px-3 py-1.5 text-xs font-medium text-[var(--hp-text-secondary)]"
          >
            <Icon className="h-3.5 w-3.5 text-[var(--hp-accent)]" aria-hidden="true" />
            <span>{label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

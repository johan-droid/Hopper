'use client';

import React from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Clock, Cpu, FileSearch, Fingerprint, Terminal } from 'lucide-react';
import { cn } from '../../lib/cn';
import { Badge, type Tone } from './primitives';
import { MOTION_SPRING, useReducedMotion } from './motion';
import { formatDuration, formatRelativeTime, shortSha } from '../../lib/format';

export type StageEvidence = 'known' | 'inferred';

export interface ExecutionStage {
  id: string;
  label: string;
  statusLabel: string;
  detail: string;
  tone: Tone;
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  /** `known` = read directly from a stored field; `inferred` = derived from stored data. */
  evidence: StageEvidence;
}

export interface ExecutionTimelineProps {
  failedAt: string;
  commitSha: string;
  exitCode?: number | null;
  durationMs?: number | null;
  snippet?: string | null;
  signatureHash?: string | null;
  errorCategory?: string | null;
  flakinessScore?: number | null;
  hasDiagnosis: boolean;
  provenanceLabel?: string | null;
  modelName?: string | null;
  prNumber?: number | null;
  className?: string;
}

/**
 * Summarizes the stored fields of a workflow failure in pipeline order. Hopper
 * does not persist per-stage execution events, so this is explicitly a
 * derived summary — never presented as a recorded timeline and never given
 * invented stage timestamps or durations.
 */
export const ExecutionTimeline: React.FC<ExecutionTimelineProps> = ({
  failedAt,
  commitSha,
  exitCode,
  durationMs,
  snippet,
  signatureHash,
  errorCategory,
  flakinessScore,
  hasDiagnosis,
  provenanceLabel,
  modelName,
  prNumber,
  className,
}) => {
  const reduced = useReducedMotion();
  const lineCount = snippet ? snippet.replace(/\r\n/g, '\n').split('\n').length : 0;
  const hasDuration = durationMs != null && Number.isFinite(durationMs) && durationMs >= 0;

  const stages: ExecutionStage[] = [
    {
      id: 'intake',
      label: 'Failure recorded',
      statusLabel: shortSha(commitSha) || 'Recorded',
      detail: `Failed ${formatRelativeTime(failedAt)} · commit ${shortSha(commitSha) || 'not stored'}`,
      tone: 'accent',
      icon: Terminal,
      evidence: 'known',
    },
    {
      id: 'scrub',
      label: 'Log scrub & slice',
      statusLabel: lineCount > 0 ? `${lineCount} ${lineCount === 1 ? 'line' : 'lines'}` : 'No excerpt',
      detail:
        lineCount > 0
          ? 'Sanitized excerpt stored; raw log not retained'
          : 'No log excerpt stored',
      tone: lineCount > 0 ? 'success' : 'neutral',
      icon: FileSearch,
      evidence: 'inferred',
    },
    {
      id: 'fingerprint',
      label: 'SHA-256 fingerprint',
      statusLabel: signatureHash ? shortSha(signatureHash, 10) : 'Not assigned',
      detail:
        [
          errorCategory || null,
          flakinessScore !== null && flakinessScore !== undefined ? `flakiness ${flakinessScore}%` : null,
        ]
          .filter(Boolean)
          .join(' · ') || 'No signature metadata',
      tone: signatureHash ? 'info' : 'neutral',
      icon: Fingerprint,
      evidence: 'known',
    },
    {
      id: 'diagnosis',
      label: 'Root-cause synthesis',
      statusLabel: hasDiagnosis ? provenanceLabel || 'Diagnosis linked' : 'Not available',
      detail: hasDiagnosis
        ? modelName || 'Stored diagnosis linked'
        : 'No diagnosis report stored',
      tone: hasDiagnosis ? 'success' : 'neutral',
      icon: Cpu,
      evidence: 'known',
    },
    {
      id: 'outcome',
      label: 'Execution outcome',
      statusLabel:
        exitCode === 0
          ? 'Passed (0)'
          : exitCode != null
            ? `Exit ${exitCode}`
            : 'Exit code not recorded',
      detail: [
        hasDuration ? formatDuration(durationMs) : 'Duration not recorded',
        prNumber ? `PR #${prNumber}` : null,
      ]
        .filter(Boolean)
        .join(' · '),
      tone: exitCode === 0 ? 'success' : exitCode != null ? 'danger' : 'neutral',
      icon: exitCode === 0 ? CheckCircle2 : Clock,
      evidence: 'known',
    },
  ];

  return (
    <section
      className={cn('surface rounded-lg px-4 py-3.5', className)}
      aria-label="Pipeline execution summary"
      data-testid="pipeline-execution-summary"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-ink-muted">
          Pipeline execution summary
        </p>
        <span className="text-[11px] text-ink-muted">
          Derived from stored failure fields · no persisted stage events
        </span>
      </div>
      <ol className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        {stages.map((stage, index) => {
          const Icon = stage.icon;
          return (
            <motion.li
              key={stage.id}
              data-evidence={stage.evidence}
              initial={reduced ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                reduced
                  ? { duration: 0 }
                  : { ...MOTION_SPRING.panel, delay: index * 0.035 }
              }
              className="flex flex-col justify-between rounded-md border border-hairline bg-base/70 px-3 py-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
                  <Icon className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
                  {stage.label}
                </span>
                <Badge tone={stage.tone} mono>
                  {stage.statusLabel}
                </Badge>
              </div>
              <p className="mt-1.5 flex items-start gap-1.5">
                <span
                  className="shrink-0 rounded bg-overlay px-1 py-0.5 font-mono text-[9px] uppercase tracking-wider text-ink-muted"
                  title={
                    stage.evidence === 'known'
                      ? 'Known: stored backend field'
                      : 'Inferred from stored data, not a recorded event'
                  }
                >
                  {stage.evidence === 'known' ? 'Known' : 'Inferred'}
                </span>
                <span className="line-clamp-2 font-mono text-[11px] leading-snug text-ink-muted" title={stage.detail}>
                  {stage.detail}
                </span>
              </p>
            </motion.li>
          );
        })}
      </ol>
    </section>
  );
};

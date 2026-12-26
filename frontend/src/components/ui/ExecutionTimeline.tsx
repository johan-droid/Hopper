'use client';

import React from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Clock, Cpu, FileSearch, Fingerprint, Terminal } from 'lucide-react';
import { cn } from '../../lib/cn';
import { Badge, type Tone } from './primitives';
import { MOTION_SPRING, useReducedMotion } from './motion';
import { formatDuration, formatRelativeTime, shortSha } from '../../lib/format';

export interface ExecutionStage {
  id: string;
  label: string;
  statusLabel: string;
  detail: string;
  tone: Tone;
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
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
 * Displays the recorded backend stages for a workflow execution using only stored
 * telemetry (never simulates live streaming).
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

  const stages: ExecutionStage[] = [
    {
      id: 'intake',
      label: 'Webhook intake',
      statusLabel: 'Recorded',
      detail: `${formatRelativeTime(failedAt)} · ${shortSha(commitSha)}`,
      tone: 'accent',
      icon: Terminal,
    },
    {
      id: 'scrub',
      label: 'Log scrub & slice',
      statusLabel: lineCount > 0 ? `${lineCount} lines` : 'Empty',
      detail: lineCount > 0 ? 'ANSI stripped, credentials redacted' : 'No log excerpt stored',
      tone: lineCount > 0 ? 'success' : 'neutral',
      icon: FileSearch,
    },
    {
      id: 'fingerprint',
      label: 'SHA-256 fingerprint',
      statusLabel: signatureHash ? shortSha(signatureHash, 10) : 'Unassigned',
      detail: [
        errorCategory || null,
        flakinessScore !== null && flakinessScore !== undefined ? `flakiness ${flakinessScore}%` : null,
      ]
        .filter(Boolean)
        .join(' · ') || 'No signature metadata',
      tone: signatureHash ? 'info' : 'neutral',
      icon: Fingerprint,
    },
    {
      id: 'diagnosis',
      label: 'Root-cause synthesis',
      statusLabel: hasDiagnosis ? provenanceLabel || 'Completed' : 'Pending',
      detail: hasDiagnosis
        ? modelName || 'Stored diagnosis attached'
        : 'No diagnosis report linked yet',
      tone: hasDiagnosis ? 'success' : 'warning',
      icon: Cpu,
    },
    {
      id: 'outcome',
      label: 'Execution outcome',
      statusLabel: exitCode === 0 ? 'Passed (0)' : exitCode != null ? `Exit ${exitCode}` : 'Recorded',
      detail: [
        durationMs != null ? formatDuration(durationMs) : 'Duration n/a',
        prNumber ? `PR #${prNumber}` : null,
      ]
        .filter(Boolean)
        .join(' · '),
      tone: exitCode === 0 ? 'success' : exitCode != null ? 'danger' : 'neutral',
      icon: exitCode === 0 ? CheckCircle2 : Clock,
    },
  ];

  return (
    <div
      className={cn('surface rounded-lg px-4 py-3.5', className)}
      aria-label="Recorded pipeline execution stages"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-ink-muted">
          Recorded execution stages
        </p>
        <span className="text-[11px] text-ink-muted">Stored backend telemetry · static snapshot</span>
      </div>
      <ol className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        {stages.map((stage, index) => {
          const Icon = stage.icon;
          return (
            <motion.li
              key={stage.id}
              initial={reduced ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                reduced
                  ? { duration: 0 }
                  : { ...MOTION_SPRING.panel, delay: index * 0.035 }
              }
              className="flex flex-col justify-between rounded-md border border-hairline bg-base/70 px-3 py-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
                  <Icon className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
                  {stage.label}
                </span>
                <Badge tone={stage.tone} mono>
                  {stage.statusLabel}
                </Badge>
              </div>
              <p className="mt-1.5 truncate font-mono text-[11px] text-ink-muted" title={stage.detail}>
                {stage.detail}
              </p>
            </motion.li>
          );
        })}
      </ol>
    </div>
  );
};

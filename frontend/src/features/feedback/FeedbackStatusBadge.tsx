import React from 'react';
import { Badge, Tone } from '../../components/ui/primitives';

const STATUS_TONE: Record<string, Tone> = {
  submitted: 'info',
  under_review: 'accent',
  planned: 'accent',
  in_progress: 'warning',
  awaiting_user: 'warning',
  resolved: 'success',
  closed: 'neutral',
  declined: 'neutral',
  triaging: 'accent',
  confirmed: 'warning',
  remediating: 'warning',
  invalid: 'neutral',
};

const PRIORITY_TONE: Record<string, Tone> = {
  low: 'neutral',
  medium: 'info',
  high: 'warning',
  critical: 'danger',
};

export function formatLabel(raw: string): string {
  return raw
    .split('_')
    .map((part) => (part.length > 0 ? part[0].toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => (
  <Badge tone={STATUS_TONE[status] ?? 'neutral'}>{formatLabel(status)}</Badge>
);

export const PriorityBadge: React.FC<{ value: string }> = ({ value }) => (
  <Badge tone={PRIORITY_TONE[value] ?? 'neutral'}>{formatLabel(value)}</Badge>
);

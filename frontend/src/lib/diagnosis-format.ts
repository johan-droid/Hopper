import type { DiagnosisHistoryItem } from '../api/schema';

export type ProvenanceKey = 'ai' | 'cache' | 'fallback' | 'unknown';
export type ProvenanceTone = 'accent' | 'success' | 'warning' | 'info' | 'neutral';

export interface ProvenanceInfo {
  key: ProvenanceKey;
  label: string;
  tone: ProvenanceTone;
  badgeLabel: string;
  detail: string | null;
}

export interface EvidenceLine {
  line_number: number;
  content: string;
  explanation?: string;
}

export interface ConfidenceLike {
  level?: string;
  score?: number;
  reasoning?: string;
}

export interface ConfidenceView {
  percent: number | null;
  level: string | null;
  reasoning: string | null;
  display: string;
}

/**
 * Resolve an honest provenance label from whichever fields the API supplied.
 * No provider/model field means unknown; we never call a result AI on guesswork.
 */
export function resolveDiagnosisProvenance(input: {
  source?: string | null;
  isFallback?: boolean | null;
  provider?: string | null;
  model?: string | null;
}): ProvenanceInfo {
  const source = (input.source ?? '').toLowerCase();
  const provider = (input.provider ?? '').toLowerCase();
  const model = (input.model ?? '').toLowerCase();
  const detail = input.provider || input.model || null;
  const modelIsHeuristic = /deterministic|fallback|heuristic|pattern-matcher/.test(model);
  const providerIsHeuristic = /deterministic|fallback|heuristic|pattern-matcher/.test(provider);

  if (source === 'cache') {
    return {
      key: 'cache',
      label: 'Cached',
      tone: 'info',
      badgeLabel: 'Cached diagnosis',
      detail: detail ?? 'Reused stored diagnosis',
    };
  }

  if (
    source === 'fallback' ||
    input.isFallback === true ||
    providerIsHeuristic ||
    modelIsHeuristic
  ) {
    return {
      key: 'fallback',
      label: 'Heuristic',
      tone: 'warning',
      badgeLabel: 'Heuristic fallback',
      detail: detail ?? 'Deterministic rule engine',
    };
  }

  if (source === 'ai' || (provider && provider !== 'unknown') || (model && !modelIsHeuristic)) {
    return {
      key: 'ai',
      label: 'AI',
      tone: 'accent',
      badgeLabel: 'AI hypothesis',
      detail,
    };
  }

  return {
    key: 'unknown',
    label: 'Not reported',
    tone: 'neutral',
    badgeLabel: 'Provenance not reported',
    detail: null,
  };
}

export function normalizeConfidenceScore(score: number | null | undefined): number | null {
  if (score === null || score === undefined || !Number.isFinite(score)) return null;
  const scaled = score <= 1 ? score * 100 : score;
  return Math.max(0, Math.min(100, Math.round(scaled)));
}

export function describeConfidence(confidence: ConfidenceLike | null | undefined): ConfidenceView {
  if (!confidence) {
    return {
      percent: null,
      level: null,
      reasoning: null,
      display: 'Confidence n/a',
    };
  }
  const percent = normalizeConfidenceScore(confidence.score);
  const level = confidence.level?.trim() || null;
  const reasoning = confidence.reasoning?.trim() || null;
  const display =
    percent === null
      ? level ?? 'Confidence n/a'
      : level
        ? `${level} · ${percent}%`
        : `${percent}%`;
  return { percent, level, reasoning, display };
}

/** Count unique signatures whose stored flakiness score meets the high-flake bar. */
export function countFlakySignatures(
  diagnoses: DiagnosisHistoryItem[],
  threshold = 60
): number {
  const maxBySignature = new Map<string, number>();
  for (const diagnosis of diagnoses) {
    const key = diagnosis.signatureHash ?? diagnosis.id;
    const score = Number(diagnosis.flakinessScore) || 0;
    maxBySignature.set(key, Math.max(maxBySignature.get(key) ?? 0, score));
  }
  return [...maxBySignature.values()].filter((score) => score >= threshold).length;
}

const REDACTIONS: Array<[RegExp, string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]{0,4000}?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED_AWS_KEY]'],
  [/\b(?:gh[pousr]|github_pat)_[A-Za-z0-9_]{20,}\b/g, '[REDACTED_GITHUB_TOKEN]'],
  [/(Authorization:\s*Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, '$1[REDACTED_TOKEN]'],
  [/\b(postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s'"]+/gi, '$1://[REDACTED_URI]'],
];

/**
 * Best-effort display masking for pasted logs. The backend scrubber remains
 * authoritative; this keeps common credentials out of the browser viewer.
 */
export function maskSecretsForDisplay(log: string): string {
  return REDACTIONS.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), log);
}

export interface DiagnosisPromptInput {
  title?: string;
  rootCause: string;
  evidence?: EvidenceLine[];
  suggestedFix?: string | null;
  reproCommand?: string | null;
  signatureHash?: string | null;
  provenanceLabel?: string | null;
  fallbackReason?: string | null;
}

export function buildFixPrompt(input: DiagnosisPromptInput): string {
  const lines: string[] = [];
  lines.push('Fix this CI failure using the structured diagnosis below.');
  lines.push('');
  lines.push('Root cause:');
  lines.push(input.rootCause.trim() || 'Not reported.');
  if (input.suggestedFix?.trim()) {
    lines.push('');
    lines.push('Suggested fix:');
    lines.push(input.suggestedFix.trim());
  }
  if (input.evidence && input.evidence.length > 0) {
    lines.push('');
    lines.push('Cited log lines:');
    for (const line of input.evidence) {
      lines.push(`L${line.line_number}: ${line.content.trim()}`);
      if (line.explanation?.trim()) lines.push(`  Why: ${line.explanation.trim()}`);
    }
  }
  if (input.reproCommand?.trim()) {
    lines.push('');
    lines.push('Reproduce:');
    lines.push(input.reproCommand.trim());
  }
  if (input.provenanceLabel || input.fallbackReason) {
    lines.push('');
    lines.push('Provenance:');
    if (input.provenanceLabel) lines.push(input.provenanceLabel);
    if (input.fallbackReason?.trim()) lines.push(`Fallback reason: ${input.fallbackReason.trim()}`);
  }
  if (input.signatureHash) {
    lines.push('');
    lines.push(`Signature: ${input.signatureHash}`);
  }
  if (input.title?.trim()) {
    lines.push('');
    lines.push(`Context: ${input.title.trim()}`);
  }
  return `${lines.join('\n')}\n`;
}

export function buildDiagnosisMarkdownSummary(input: DiagnosisPromptInput & {
  confidence?: string | null;
  status?: string | null;
}): string {
  const lines: string[] = [];
  lines.push(`## Hopper diagnosis${input.title ? `: ${input.title}` : ''}`);
  if (input.status) lines.push(`- Status: ${input.status}`);
  if (input.provenanceLabel) lines.push(`- Provenance: ${input.provenanceLabel}`);
  if (input.confidence) lines.push(`- Confidence: ${input.confidence}`);
  if (input.signatureHash) lines.push(`- Signature: \`${input.signatureHash}\``);
  lines.push('');
  lines.push('### Root cause');
  lines.push(input.rootCause.trim() || 'Not reported.');
  if (input.suggestedFix?.trim()) {
    lines.push('');
    lines.push('### Suggested fix');
    lines.push(input.suggestedFix.trim());
  }
  if (input.evidence && input.evidence.length > 0) {
    lines.push('');
    lines.push('### Cited log lines');
    for (const line of input.evidence) {
      lines.push(`- \`L${line.line_number}\`: \`${line.content.trim().replace(/`/g, "'")}\``);
      if (line.explanation?.trim()) lines.push(`  - ${line.explanation.trim()}`);
    }
  }
  if (input.reproCommand?.trim()) {
    lines.push('');
    lines.push('### Reproduction');
    lines.push('```bash');
    lines.push(input.reproCommand.trim());
    lines.push('```');
  }
  if (input.fallbackReason?.trim()) {
    lines.push('');
    lines.push(`> Fallback reason: ${input.fallbackReason.trim()}`);
  }
  return `${lines.join('\n')}\n`;
}

/** Mandatory raw-log normalization entry point. Callers cannot construct the
 * downstream stage values without passing through ANSI removal and scrubbing. */
import { stripAnsiAndRunnerNoise } from './ansi-stripper.js';
import { scrubSecrets } from './secret-scrubber.js';
import { sliceFailedStepLog, type SlicedLogResult } from './log-slicer.js';
import { computeFailureSignature, type ErrorSignature } from './fingerprinter.js';

declare const scrubbedBrand: unique symbol;
export type ScrubbedLog = string & { readonly [scrubbedBrand]: true };
export interface NormalizedFailureLog {
  readonly scrubbed: ScrubbedLog;
  readonly sliced: SlicedLogResult;
  readonly fingerprint: ErrorSignature;
}

export function scrubUntrustedContext(value?: string | null): string | undefined {
  if (!value) return undefined;
  // Bound before regex work; untrusted context only needs the leading window.
  const bounded = value.length > 1_000_000 ? value.slice(0, 1_000_000) : value;
  return scrubSecrets(stripAnsiAndRunnerNoise(bounded)).slice(0, 12_000);
}

function boundRawLog(raw: string): string {
  return raw.length > 600_000
    ? `${raw.slice(0, 150_000)}\n[... middle of CI log omitted ...]\n${raw.slice(-450_000)}`
    : raw;
}

export function normalizeFailureLog(raw: string, job: string, step: string, context?: { commitDiff?: string; workflowDefinition?: string | null }): NormalizedFailureLog & { context: { commitDiff?: string; workflowDefinition?: string } } {
  // Bound before ANSI/secret regex passes so oversized logs cannot burn CPU.
  const scrubbed = scrubSecrets(stripAnsiAndRunnerNoise(boundRawLog(raw))) as ScrubbedLog;
  const sliced = sliceFailedStepLog(scrubbed);
  const fingerprint = computeFailureSignature(job, step, sliced.detectedTestIdentifier, sliced.cleanedSnippet, {
    exitCode: sliced.detectedExitCode,
  });
  return { scrubbed, sliced, fingerprint, context: {
    commitDiff: scrubUntrustedContext(context?.commitDiff),
    workflowDefinition: scrubUntrustedContext(context?.workflowDefinition),
  } };
}

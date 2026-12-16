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
  return value ? scrubSecrets(stripAnsiAndRunnerNoise(value)).slice(0, 12_000) : undefined;
}

export function normalizeFailureLog(raw: string, job: string, step: string, context?: { commitDiff?: string; workflowDefinition?: string | null }): NormalizedFailureLog & { context: { commitDiff?: string; workflowDefinition?: string } } {
  const scrubbed = scrubSecrets(stripAnsiAndRunnerNoise(raw)) as ScrubbedLog;
  const sliced = sliceFailedStepLog(scrubbed);
  const fingerprint = computeFailureSignature(job, step, sliced.detectedTestIdentifier, sliced.cleanedSnippet, {
    exitCode: sliced.detectedExitCode,
  });
  return { scrubbed, sliced, fingerprint, context: {
    commitDiff: scrubUntrustedContext(context?.commitDiff),
    workflowDefinition: scrubUntrustedContext(context?.workflowDefinition),
  } };
}

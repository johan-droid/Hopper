/**
 * Strips ANSI escape sequences (CSI & OSC), unsafe control/bidi characters,
 * carriage-return progress overwrites, GitHub Actions timestamps, and internal runner noise.
 */

export const ANSI_OSC_REGEX = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;
export const ANSI_REGEX = /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g;
export const UNSAFE_CONTROL_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;
export const GH_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z\s?/gm;
export const GH_RUNNER_NOISE_REGEX = /^##\[(group|endgroup|command|debug)\].*$/gm;

export function stripAnsiAndRunnerNoise(raw: string): string {
  const cleaned = raw
    .replace(ANSI_OSC_REGEX, '')
    .replace(ANSI_REGEX, '')
    .replace(UNSAFE_CONTROL_REGEX, '')
    .replace(/\r\n/g, '\n')
    // Collapse terminal progress-bar overwrites (bare \r) to the final visible text on each line.
    .replace(/[^\n]*\r/g, '');
  return cleaned
    .replace(GH_TIMESTAMP_REGEX, '')
    .replace(GH_RUNNER_NOISE_REGEX, '');
}

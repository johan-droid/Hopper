/**
 * Hopper Local Development Orchestrator — Process Supervision, Lockfile & Conflict Detection
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawn, execSync } from 'node:child_process';
import * as readline from 'node:readline';
import {
  REPO_ROOT,
  BACKEND_DIR,
  FRONTEND_DIR,
  LOCK_FILE,
  SESSION_FILE,
  TIMEOUTS,
  PORTS,
} from './config.mjs';
import { log, writeLogToFile } from './logger.mjs';

/**
 * Check if a PID is alive.
 */
export function isPidAlive(pid) {
  if (!pid || typeof pid !== 'number' || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM'; // Alive but owned by different user
  }
}

/**
 * Read detailed process information from /proc/<pid>.
 */
export function getProcessInfo(pid) {
  if (!isPidAlive(pid)) return null;

  let cmdline = '';
  let cwd = '';
  let exe = '';

  try {
    const rawCmd = fs.readFileSync(`/proc/${pid}/cmdline`);
    cmdline = rawCmd.toString().replace(/\0/g, ' ').trim();
  } catch {}

  try {
    cwd = fs.readlinkSync(`/proc/${pid}/cwd`);
  } catch {}

  try {
    exe = fs.readlinkSync(`/proc/${pid}/exe`);
  } catch {}

  return { pid, cmdline, cwd, exe, isAlive: true };
}

/**
 * Confidently classify whether a PID belongs to Hopper development components.
 * IMPORTANT: Explicitly protects IDEs, MCP servers, system services, and unrelated processes.
 */
export function classifyProcess(pid) {
  const info = getProcessInfo(pid);
  if (!info) return null;

  const { cmdline, cwd } = info;
  if (!cmdline) return null;

  // Protected patterns — NEVER classify as Hopper dev component
  const isProtected =
    cmdline.includes('antigravity') ||
    cmdline.includes('agy ') ||
    cmdline.includes('--hub') ||
    cmdline.includes('mcp') ||
    cmdline.includes('rea') ||
    cmdline.includes('playwright-mcp') ||
    cmdline.includes('mempalace') ||
    cmdline.includes('vscode') ||
    cmdline.includes('cline') ||
    cmdline.includes('opencode');

  if (isProtected) {
    return null;
  }

  // Check if cwd is inside Hopper workspace
  const isInRepo = cwd && (cwd === REPO_ROOT || cwd.startsWith(REPO_ROOT + path.sep));

  // 1. Hopper Orchestrator
  if (cmdline.includes('scripts/local/start.mjs')) {
    return 'orchestrator';
  }

  // 2. Hopper Backend Server
  if (
    (isInRepo || cwd === BACKEND_DIR) &&
    (cmdline.includes('src/server/index.ts') ||
     cmdline.includes('dist/server/index.js') ||
     (cmdline.includes('tsx') && cmdline.includes('server/index')))
  ) {
    return 'backend';
  }

  // 3. Hopper Background Worker
  if (
    (isInRepo || cwd === BACKEND_DIR) &&
    (cmdline.includes('src/workers/worker-entry.ts') ||
     cmdline.includes('dist/workers/worker-entry.js') ||
     (cmdline.includes('tsx') && cmdline.includes('worker-entry')))
  ) {
    return 'worker';
  }

  // 4. Hopper Frontend (Next.js or Vite)
  if (
    (isInRepo || cwd === FRONTEND_DIR) &&
    (cmdline.includes('next dev') ||
      cmdline.includes('next start') ||
      cmdline.includes('next-server') ||
      cmdline.includes('frontend/node_modules/.bin/next') ||
      cmdline.includes('vite') ||
      cmdline.includes('frontend/node_modules/.bin/vite'))
  ) {
    return 'frontend';
  }

  return null;
}

/**
 * Scan Linux /proc filesystem for any lingering Hopper processes.
 */
export function findHopperProcesses() {
  const results = [];
  try {
    const entries = fs.readdirSync('/proc');
    for (const entry of entries) {
      if (!/^\d+$/.test(entry)) continue;
      const pid = parseInt(entry, 10);
      if (pid === process.pid) continue; // Exclude current process

      const type = classifyProcess(pid);
      if (type) {
        const info = getProcessInfo(pid);
        results.push({ pid, type, info });
      }
    }
  } catch (err) {
    log('orchestrator', `Process scan warning: ${err.message}`, 'warn');
  }
  return results;
}

/**
 * Find the exact PID listening on a given TCP port using /proc/net/tcp.
 */
export function getListeningPidForPort(port) {
  const hexPort = port.toString(16).toUpperCase().padStart(4, '0');
  const inodes = new Set();

  for (const file of ['/proc/net/tcp', '/proc/net/tcp6']) {
    if (!fs.existsSync(file)) continue;
    try {
      const lines = fs.readFileSync(file, 'utf8').split('\n').slice(1);
      for (const line of lines) {
        const parts = line.trim().split(/\s+/);
        if (parts.length < 10) continue;
        const localPart = parts[1];
        const state = parts[3];
        const colonIdx = localPart.lastIndexOf(':');
        if (colonIdx === -1) continue;
        const localPort = localPart.slice(colonIdx + 1);

        // 0A = TCP_LISTEN
        if (localPort === hexPort && state === '0A') {
          inodes.add(parts[9]);
        }
      }
    } catch {}
  }

  if (inodes.size === 0) return null;

  try {
    const pids = fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p));
    for (const pidStr of pids) {
      const pid = parseInt(pidStr, 10);
      try {
        const fdDir = `/proc/${pid}/fd`;
        if (!fs.existsSync(fdDir)) continue;
        const fds = fs.readdirSync(fdDir);
        for (const fd of fds) {
          try {
            const link = fs.readlinkSync(`${fdDir}/${fd}`);
            const match = link.match(/^socket:\[(\d+)\]$/);
            if (match && inodes.has(match[1])) {
              return pid;
            }
          } catch {}
        }
      } catch {}
    }
  } catch {}

  // Fallback: try lsof -iTCP:<port> -sTCP:LISTEN -t
  try {
    const out = execSync(`lsof -iTCP:${port} -sTCP:LISTEN -t 2>/dev/null`, {
      encoding: 'utf8',
      timeout: 3000,
    }).trim();
    if (out) {
      const firstPid = parseInt(out.split('\n')[0], 10);
      if (firstPid && !isNaN(firstPid)) return firstPid;
    }
  } catch {}

  return null;
}

/**
 * Detect port conflicts and verify ownership before starting.
 */
export function detectPortConflict(port, componentName) {
  const pid = getListeningPidForPort(port);
  if (!pid) {
    return { hasConflict: false };
  }

  const info = getProcessInfo(pid);
  const classification = classifyProcess(pid);

  if (classification) {
    return {
      hasConflict: true,
      isHopper: true,
      component: classification,
      pid,
      info,
    };
  }

  // Unrelated application is using this port!
  return {
    hasConflict: true,
    isHopper: false,
    pid,
    info,
    error: `Port ${port} required for Hopper ${componentName} is occupied by an unrelated process (PID: ${pid}, cmd: "${info?.cmdline?.slice(0, 80) || 'unknown'}"). Cannot safely terminate.`,
  };
}

/**
 * Recursively find all child/descendant PIDs of a given process.
 */
export function getDescendantPids(rootPid) {
  if (!rootPid || typeof rootPid !== 'number') return [];
  let pids = [];
  try {
    pids = fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p)).map(Number);
  } catch {
    return [];
  }

  const ppidMap = new Map();
  for (const pid of pids) {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      const lastParen = stat.lastIndexOf(')');
      if (lastParen !== -1) {
        const rest = stat.slice(lastParen + 2).split(' ');
        const ppid = parseInt(rest[1], 10);
        if (!ppidMap.has(ppid)) ppidMap.set(ppid, []);
        ppidMap.get(ppid).push(pid);
      }
    } catch {}
  }

  const descendants = [];
  function collect(parent) {
    const children = ppidMap.get(parent) || [];
    for (const child of children) {
      descendants.push(child);
      collect(child);
    }
  }
  collect(rootPid);
  return descendants;
}

/**
 * Gracefully terminate a process and all its child descendants with SIGTERM, then bounded SIGKILL.
 */
export async function terminateProcess(pid, { gracefulTimeoutMs = TIMEOUTS.gracefulShutdownMs, label = 'process' } = {}) {
  if (!isPidAlive(pid)) return true;

  const targetPids = [...getDescendantPids(pid), pid];
  log('orchestrator', `Sending SIGTERM to ${label} (PID: ${pid}, plus ${targetPids.length - 1} children)...`);

  for (const p of targetPids) {
    try {
      process.kill(p, 'SIGTERM');
    } catch (err) {
      if (err.code !== 'ESRCH') {
        log('orchestrator', `Failed to send SIGTERM to ${p}: ${err.message}`, 'warn');
      }
    }
  }

  const deadline = Date.now() + gracefulTimeoutMs;
  while (Date.now() < deadline) {
    const stillAlive = targetPids.filter(isPidAlive);
    if (stillAlive.length === 0) {
      log('orchestrator', `${label} (PID: ${pid}) and all child processes terminated gracefully.`);
      return true;
    }
    await new Promise((r) => setTimeout(r, 150));
  }

  // Any remaining processes did not exit in time; send SIGKILL
  const lingering = targetPids.filter(isPidAlive);
  if (lingering.length > 0) {
    log('orchestrator', `${label} (${lingering.length} process(es)) did not exit within ${gracefulTimeoutMs}ms; sending SIGKILL...`, 'warn');
    for (const p of lingering) {
      try {
        process.kill(p, 'SIGKILL');
      } catch {}
    }

    const killDeadline = Date.now() + 2000;
    while (Date.now() < killDeadline) {
      if (!targetPids.some(isPidAlive)) {
        log('orchestrator', `${label} (PID: ${pid}) forcefully killed.`);
        return true;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  return !isPidAlive(pid);
}

/**
 * Acquire orchestrator instance lock. Prevents competing orchestrators.
 */
export function acquireLock() {
  if (fs.existsSync(LOCK_FILE)) {
    try {
      const lockData = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8'));
      const activePid = lockData.pid;

      if (isPidAlive(activePid)) {
        const info = getProcessInfo(activePid);
        if (info && info.cmdline.includes('start.mjs')) {
          throw new Error(
            `Another Hopper local development orchestrator is currently running (PID: ${activePid}, started at: ${lockData.startedAt}). Use 'npm run local:status' to inspect or 'npm run local:stop' to terminate it first.`
          );
        }
      }

      // Stale lock from a dead or non-Hopper process
      log('orchestrator', `Removing stale lock file from dead PID ${activePid}.`, 'warn');
      fs.unlinkSync(LOCK_FILE);
    } catch (err) {
      if (err.message.includes('Another Hopper local development orchestrator')) {
        throw err;
      }
      // Unparseable lock file; remove it
      try { fs.unlinkSync(LOCK_FILE); } catch {}
    }
  }

  const lockPayload = {
    pid: process.pid,
    startedAt: new Date().toISOString(),
    cwd: process.cwd(),
    nodeVersion: process.version,
  };

  fs.writeFileSync(LOCK_FILE, JSON.stringify(lockPayload, null, 2), { flag: 'wx' });
  return true;
}

/**
 * Release orchestrator instance lock.
 */
export function releaseLock() {
  try {
    if (fs.existsSync(LOCK_FILE)) {
      const lockData = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8'));
      if (lockData.pid === process.pid) {
        fs.unlinkSync(LOCK_FILE);
      }
    }
  } catch {}
}

/**
 * Save active session state to .runtime/local/session.json.
 */
export function saveSession(data) {
  try {
    fs.writeFileSync(SESSION_FILE, JSON.stringify(data, null, 2));
  } catch (err) {
    log('orchestrator', `Failed to save session state: ${err.message}`, 'warn');
  }
}

/**
 * Load active session state.
 */
export function loadSession() {
  if (!fs.existsSync(SESSION_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Clear session state file.
 */
export function clearSession() {
  try {
    if (fs.existsSync(SESSION_FILE)) {
      fs.unlinkSync(SESSION_FILE);
    }
  } catch {}
}

/**
 * Run a short-lived command with live, prefixed output streaming and a hard
 * timeout. Replaces buffered `execSync` execution: the caller (and the user)
 * sees child output as it is produced instead of staring at a frozen terminal.
 *
 * - Streams stdout/stderr line by line with a `[label]` prefix (or via onLine).
 * - Keeps only a bounded ring buffer of recent output for error reporting.
 * - On timeout: SIGTERM to the whole process tree, bounded grace period, then
 *   SIGKILL to stragglers. Never kills anything outside the child's tree.
 * - Resolves { code, signal, durationMs, timedOut, tail }; never throws for
 *   non-zero exit codes (callers branch on the result).
 */
export async function runStreaming(
  command,
  args = [],
  {
    label = command,
    cwd = REPO_ROOT,
    timeoutMs = 10 * 60 * 1000,
    warnAfterMs = null,
    graceMs = TIMEOUTS.gracefulShutdownMs,
    env = {},
    onLine = null,
    tailLines = 40,
    signal = null,
  } = {}
) {
  const startedAt = Date.now();
  if (signal?.aborted) {
    return {
      pid: null,
      code: null,
      signal: 'SIGTERM',
      durationMs: 0,
      timedOut: false,
      cancelled: true,
      tail: [],
    };
  }

  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  });

  const stdoutLines = [];
  const stderrLines = [];
  const pushLine = (buf, line) => {
    buf.push(line);
    if (buf.length > tailLines) buf.shift();
  };

  const pump = (stream, buf, level) => {
    if (!stream) return;
    const rl = readline.createInterface({ input: stream, terminal: false });
    rl.on('line', (line) => {
      if (!line.trim()) return;
      pushLine(buf, line);
      if (onLine) onLine(line, level);
      else log(label, line, level);
    });
  };
  pump(child.stdout, stdoutLines, 'info');
  pump(child.stderr, stderrLines, 'warn');

  let warnTimer = null;
  if (warnAfterMs) {
    warnTimer = setInterval(() => {
      const elapsedS = Math.round((Date.now() - startedAt) / 1000);
      const lastLine = stdoutLines[stdoutLines.length - 1] || stderrLines[stderrLines.length - 1] || '';
      const detail = lastLine ? ` (last: ${lastLine.slice(0, 80)})` : '';
      log('orchestrator', `${label} [PID ${child.pid}] still running (${elapsedS}s elapsed)${detail}...`, 'warn');
    }, warnAfterMs);
  }

  let timedOut = false;
  let cancelled = false;
  let terminationPromise = null;
  const killTree = () => {
    if (!terminationPromise) {
      terminationPromise = terminateProcess(child.pid, { gracefulTimeoutMs: graceMs, label });
    }
    return terminationPromise;
  };

  let timeoutId = null;
  const timeoutResult = new Promise((resolve) => {
    timeoutId = setTimeout(() => {
      timedOut = true;
      log(
        'orchestrator',
        `${label} exceeded its ${Math.round(timeoutMs / 1000)}s timeout; terminating process tree (SIGTERM, then SIGKILL after grace period)...`,
        'error'
      );
      void killTree().then(() => resolve('timeout'));
    }, timeoutMs);
    timeoutId.unref?.();
  });

  let abortHandler = null;
  const abortResult = new Promise((resolve) => {
    if (!signal) return;
    abortHandler = () => {
      cancelled = true;
      log(
        'orchestrator',
        `${label} cancelled; terminating process tree (PID ${child.pid})...`,
        'warn'
      );
      void killTree().then(() => resolve('cancelled'));
    };
    signal.addEventListener('abort', abortHandler, { once: true });
  });

  const exitResult = new Promise((resolve) => {
    child.once('exit', (code, exitSig) => resolve({ code, signal: exitSig }));
    child.once('error', (err) => {
      log('orchestrator', `${label} failed to start: ${err.message}`, 'error');
      resolve({ code: -1, signal: null, spawnError: err });
    });
  });

  const outcome = await Promise.race([exitResult, timeoutResult, abortResult]);
  clearTimeout(timeoutId);
  if (warnTimer) clearInterval(warnTimer);
  if (signal && abortHandler) signal.removeEventListener('abort', abortHandler);

  if (outcome === 'timeout' || outcome === 'cancelled') {
    // Tree was killed; wait briefly for the exit event so the parent never
    // reports completion while the child may still be alive.
    let settleTimer = null;
    await Promise.race([
      exitResult,
      new Promise((r) => {
        settleTimer = setTimeout(r, graceMs + 2000);
      }),
    ]);
    if (settleTimer) clearTimeout(settleTimer);
    return {
      pid: child.pid,
      code: null,
      signal: 'SIGTERM',
      durationMs: Date.now() - startedAt,
      timedOut,
      cancelled,
      tail: [...stdoutLines, ...stderrLines],
    };
  }

  if (outcome.spawnError) {
    return {
      pid: child.pid,
      code: -1,
      signal: null,
      durationMs: Date.now() - startedAt,
      timedOut: false,
      cancelled: false,
      spawnError: outcome.spawnError,
      tail: [...stdoutLines, ...stderrLines],
    };
  }

  return {
    pid: child.pid,
    code: outcome.code,
    signal: outcome.signal,
    durationMs: Date.now() - startedAt,
    timedOut,
    cancelled,
    tail: [...stdoutLines, ...stderrLines],
  };
}

/**
 * Spawn a child process under orchestrator supervision.
 *
 * When `readyPattern` is provided the returned object exposes a `ready`
 * promise that resolves on the first matching stdout line (a real readiness
 * contract instead of a fixed sleep) and rejects with an actionable error if
 * the child exits first or `readyTimeoutMs` elapses.
 */
export function spawnSupervisedProcess({
  name,
  command,
  args = [],
  cwd = REPO_ROOT,
  env = {},
  onFatalExit,
  readyPattern = null,
  readyTimeoutMs = TIMEOUTS.workerReadyMs,
}) {
  const mergedEnv = { ...process.env, ...env };

  const child = spawn(command, args, {
    cwd,
    env: mergedEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  });

  const pid = child.pid;
  log('orchestrator', `Spawned ${name} [PID: ${pid}]: ${command} ${args.join(' ')}`);

  let hasExited = false;
  let exitCode = null;
  let exitSignal = null;

  let readyResolve = null;
  let readyReject = null;
  let readySettled = false;
  let readyTimer = null;

  const settleReadyFailure = (message) => {
    if (readySettled || !readyPattern) return;
    readySettled = true;
    clearTimeout(readyTimer);
    readyReject?.(new Error(`${name} never became ready: ${message}`));
  };

  let readyPromise;
  if (readyPattern) {
    readyPromise = new Promise((resolve, reject) => {
      readyResolve = resolve;
      readyReject = reject;
      readyTimer = setTimeout(() => {
        settleReadyFailure(
          `no output matched ${readyPattern} within ${readyTimeoutMs}ms. Check component logs above; the process may still be initializing or may have failed.`
        );
      }, readyTimeoutMs);
      readyTimer.unref?.();
    });
  }

  const handleLine = (line, level) => {
    if (readyPattern && !readySettled && readyPattern.test(line)) {
      readySettled = true;
      clearTimeout(readyTimer);
      readyResolve?.(line);
    }
    log(name, line, level);
  };

  // Stream stdout with component prefix
  const stdoutRl = readline.createInterface({ input: child.stdout, terminal: false });
  stdoutRl.on('line', (line) => {
    if (!line.trim()) return;
    handleLine(line, 'info');
  });

  // Stream stderr with component prefix
  const stderrRl = readline.createInterface({ input: child.stderr, terminal: false });
  stderrRl.on('line', (line) => {
    if (!line.trim()) return;
    handleLine(line, 'warn');
  });

  child.on('exit', (code, signal) => {
    hasExited = true;
    exitCode = code;
    exitSignal = signal;
    const exitMsg = `${name} [PID: ${pid}] exited with code ${code}${signal ? ` (signal: ${signal})` : ''}`;
    log(name, exitMsg, code === 0 ? 'info' : 'error');
    settleReadyFailure(`process exited with code ${code}${signal ? ` (signal ${signal})` : ''} before reporting readiness`);

    if (code !== 0 && code !== null && onFatalExit) {
      onFatalExit({ name, pid, code, signal });
    }
  });

  child.on('error', (err) => {
    log(name, `Failed to start process: ${err.message}`, 'error');
    settleReadyFailure(`failed to start: ${err.message}`);
    if (onFatalExit) {
      onFatalExit({ name, pid, error: err });
    }
  });

  return {
    name,
    pid,
    child,
    ready: readyPromise,
    get hasExited() {
      return hasExited;
    },
    get exitCode() {
      return exitCode;
    },
    get exitSignal() {
      return exitSignal;
    },
    async stop(timeoutMs = TIMEOUTS.gracefulShutdownMs) {
      if (hasExited) return true;
      return terminateProcess(pid, { gracefulTimeoutMs: timeoutMs, label: name });
    },
  };
}


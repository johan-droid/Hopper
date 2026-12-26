#!/usr/bin/env node
/**
 * Hopper — Repository Hygiene & Drift Validator
 *
 * Enforces structural, security, dependency, and documentation invariants
 * across the repository without adding third-party tooling overhead.
 *
 * Usage:
 *   node scripts/ci/check-repo-hygiene.mjs
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = process.cwd();
const failures = [];
const warnings = [];

function fail(message) {
  failures.push(message);
}

function warn(message) {
  warnings.push(message);
}

function readText(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

function exists(relPath) {
  return fs.existsSync(path.join(REPO_ROOT, relPath));
}

function getTrackedFiles() {
  const out = execFileSync('git', ['ls-files'], { cwd: REPO_ROOT, encoding: 'utf8' });
  return out
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

// ---------------------------------------------------------------------------
// 1. Tracked artifacts, secrets, and forbidden environment files
// ---------------------------------------------------------------------------
const trackedFiles = getTrackedFiles();

const forbiddenTrackedPatterns = [
  { re: /(^|\/)\.env($|\.)/, allow: /\.env\.example$/, reason: 'Committed environment file' },
  { re: /\.(pem|key|p12|pfx|jks)$/, reason: 'Committed key/certificate file' },
  { re: /(^|\/)(id_rsa|id_ed25519)$/, reason: 'Committed SSH private key' },
  { re: /(^|\/)node_modules\//, reason: 'Tracked node_modules directory' },
  { re: /(^|\/)(dist|\.next|\.turbo|coverage)\//, reason: 'Tracked build/coverage artifact' },
  { re: /(^|\/)test-results\//, reason: 'Tracked Playwright test-results output' },
  { re: /(^|\/)\.playwright-mcp\//, reason: 'Tracked Playwright MCP temporary directory' },
  { re: /\.tsbuildinfo$/, reason: 'Tracked TypeScript incremental build cache' },
  { re: /(^|\/)LIFECYCLE_REPORT\.md$/, reason: 'Tracked generated lifecycle report' },
  { re: /\.log$/, reason: 'Tracked log file' },
];

for (const file of trackedFiles) {
  for (const rule of forbiddenTrackedPatterns) {
    if (rule.re.test(file) && (!rule.allow || !rule.allow.test(file))) {
      fail(`${rule.reason}: ${file}`);
    }
  }
  const fullPath = path.join(REPO_ROOT, file);
  if (fs.existsSync(fullPath) && fs.statSync(fullPath).size === 0) {
    fail(`Empty zero-byte tracked file: ${file}`);
  }
}

// ---------------------------------------------------------------------------
// 2. .gitignore coverage
// ---------------------------------------------------------------------------
if (!exists('.gitignore')) {
  fail('Missing root .gitignore file');
} else {
  const gitignore = readText('.gitignore');
  const requiredIgnorePatterns = [
    'node_modules/',
    'dist/',
    '.env*',
    '!.env.example',
    '.next/',
    'coverage/',
    'test-results/',
    'backend/LIFECYCLE_REPORT.md',
  ];
  for (const pattern of requiredIgnorePatterns) {
    if (!gitignore.split(/\r?\n/).some((line) => line.trim() === pattern)) {
      fail(`Missing required .gitignore pattern: ${pattern}`);
    }
  }
}

// ---------------------------------------------------------------------------
// 3. Retired architecture & legacy artifact guard
// ---------------------------------------------------------------------------
const retiredPackages = ['bullmq', 'ioredis', '@vercel/queue', 'wrangler'];
for (const pkgPath of ['package.json', 'backend/package.json', 'frontend/package.json']) {
  if (!exists(pkgPath)) {
    fail(`Missing package manifest: ${pkgPath}`);
    continue;
  }
  try {
    const pkg = JSON.parse(readText(pkgPath));
    const allDeps = {
      ...(pkg.dependencies ?? {}),
      ...(pkg.devDependencies ?? {}),
    };
    for (const retired of retiredPackages) {
      if (retired in allDeps) {
        fail(`Retired dependency '${retired}' found in ${pkgPath}`);
      }
    }
  } catch (err) {
    fail(`Invalid JSON in ${pkgPath}: ${err.message}`);
  }
}

const retiredPathsMustNotExist = [
  'frontend/src/main.tsx',
  'frontend/src/app/App.tsx',
  'frontend/src/components/layout/RouteErrorBoundary.tsx',
  'frontend/vite.config.ts',
  'frontend/vercel.json',
  'scripts/verify-frontend-e2e.py',
  'scripts/ci/verify-deployment.sh',
];
for (const legacyPath of retiredPathsMustNotExist) {
  if (exists(legacyPath)) {
    fail(`Retired legacy file still present: ${legacyPath}`);
  }
}

// ---------------------------------------------------------------------------
// 4. Package lockfile & Vercel multi-service consistency
// ---------------------------------------------------------------------------
for (const lockfile of ['package-lock.json', 'backend/package-lock.json', 'frontend/package-lock.json']) {
  if (!exists(lockfile)) {
    fail(`Missing required lockfile: ${lockfile}`);
  } else {
    try {
      JSON.parse(readText(lockfile));
    } catch (err) {
      fail(`Corrupt JSON in ${lockfile}: ${err.message}`);
    }
  }
}

if (!exists('vercel.json')) {
  fail('Missing root vercel.json');
} else {
  try {
    const vercel = JSON.parse(readText('vercel.json'));
    if (vercel.services?.backend?.runtime !== 'container') {
      fail('vercel.json services.backend.runtime must be "container"');
    }
    if (vercel.services?.frontend?.framework !== 'nextjs') {
      fail('vercel.json services.frontend.framework must be "nextjs"');
    }
    if (
      vercel.git?.deploymentEnabled?.main !== true ||
      vercel.git?.deploymentEnabled?.['**'] !== false
    ) {
      fail('vercel.json must restrict branch deployments via git.deploymentEnabled: { "**": false, "main": true }');
    }
  } catch (err) {
    fail(`Invalid JSON in vercel.json: ${err.message}`);
  }
}

// ---------------------------------------------------------------------------
// 5. Documentation link integrity (canonical navigation & maintenance docs)
// ---------------------------------------------------------------------------
const onboardingDocs = exists('docs/onboarding')
  ? fs
      .readdirSync(path.join(REPO_ROOT, 'docs/onboarding'))
      .filter((f) => f.endsWith('.md'))
      .sort()
      .map((f) => `docs/onboarding/${f}`)
  : [];

const docsToCheck = [
  'README.md',
  'AGENTS.md',
  'docs/README.md',
  'docs/development/CONTRIBUTING.md',
  'docs/development/REPOSITORY_MAINTENANCE.md',
  ...onboardingDocs,
];

const linkPattern = /\[[^\]]+\]\(([^)]+)\)/g;

for (const docPath of docsToCheck) {
  if (!exists(docPath)) {
    fail(`Required authoritative doc missing: ${docPath}`);
    continue;
  }
  const content = readText(docPath);
  const lines = content.split(/\r?\n/);
  let inFence = false;
  let inMermaid = false;
  let mermaidLines = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      if (!inFence) {
        inFence = true;
        inMermaid = /^\s*```mermaid\s*$/i.test(line);
        mermaidLines = 0;
      } else {
        if (inMermaid && mermaidLines === 0) {
          fail(`Empty Mermaid block in ${docPath}:${i + 1}`);
        }
        inFence = false;
        inMermaid = false;
      }
      continue;
    }
    if (inFence) {
      if (inMermaid && line.trim()) {
        mermaidLines += 1;
      }
      continue;
    }
    let match;
    while ((match = linkPattern.exec(line)) !== null) {
      const rawTarget = match[1].trim();
      if (
        !rawTarget ||
        rawTarget.startsWith('http://') ||
        rawTarget.startsWith('https://') ||
        rawTarget.startsWith('mailto:') ||
        rawTarget.startsWith('#')
      ) {
        continue;
      }
      if (rawTarget.startsWith('file://')) {
        fail(`Absolute file:// link in ${docPath}:${i + 1}: ${rawTarget}`);
        continue;
      }
      const targetWithoutAnchor = rawTarget.split('#')[0].split('?')[0];
      if (!targetWithoutAnchor) continue;
      const resolved = path.resolve(path.dirname(path.join(REPO_ROOT, docPath)), targetWithoutAnchor);
      if (!fs.existsSync(resolved)) {
        fail(`Broken markdown link in ${docPath}:${i + 1} -> ${rawTarget}`);
      }
    }
  }
  if (inFence) {
    fail(`Unclosed fenced code block in ${docPath}`);
  }
}

// Check docs/README.md references cover all top-level guides in docs/
if (exists('docs/README.md')) {
  const docsReadme = readText('docs/README.md');
  for (const requiredRef of [
    'development/REPOSITORY_MAINTENANCE.md',
    'development/CONTRIBUTING.md',
    'onboarding/README.md',
    'project/CURRENT_STATE.md',
    'ROUTE_COMPONENT_MATRIX.md',
    'SYSTEM_TOUR.md',
  ]) {
    if (!docsReadme.includes(requiredRef)) {
      warn(`docs/README.md does not reference ${requiredRef}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log(`[HYGIENE] Scanned ${trackedFiles.length} tracked files across Hopper.`);
if (warnings.length > 0) {
  console.warn('[HYGIENE] Warnings:');
  for (const w of warnings) console.warn(`  - ${w}`);
}

if (failures.length > 0) {
  console.error(`\n❌ REPOSITORY HYGIENE FAILED (${failures.length} violation${failures.length === 1 ? '' : 's'}):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log('✔ REPOSITORY HYGIENE PASSED (artifacts, secrets, lockfiles, retired deps, and docs clean).');

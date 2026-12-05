#!/usr/bin/env node
import fs from 'node:fs';

const raw = fs.readFileSync('wrangler.jsonc', 'utf8');
const stripped = raw.replace(
  /"(?:[^"\\]|\\.)*"|(\/\/.*$|\/\*[\s\S]*?\*\/)/gm,
  (match, comment) => (comment ? '' : match)
);
const cfg = JSON.parse(stripped);

if (!cfg.name || (cfg.main !== 'backend/dist/worker.js' && cfg.main !== 'backend/src/worker.ts')) {
  throw new Error(`wrangler.jsonc name or main entry invalid: ${cfg.main}`);
}
if (cfg.assets?.directory !== 'frontend/dist' || cfg.assets?.not_found_handling !== 'single-page-application') {
  throw new Error('wrangler.jsonc assets SPA config invalid');
}
if (!Array.isArray(cfg.triggers?.crons) || cfg.triggers.crons.length === 0) {
  throw new Error('wrangler.jsonc cron triggers missing');
}
if (!fs.existsSync('frontend/public/_headers')) {
  throw new Error('frontend/public/_headers security header rules missing');
}

console.log('wrangler.jsonc & _headers valid: unified Worker + Static Assets verified.');

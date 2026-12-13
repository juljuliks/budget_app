#!/usr/bin/env node
// Every user action has a scenario (tests/RULES.md «Каждое действие — тест»): the exported functions of the slices'
// models and commands (src/{entities,features,screens}/**/*.ts) that no scenario (`*.screen.test.tsx`, Jest project
// `ui`) ran even once. A function listed is an action no test reaches the way the user does, or dead code.
//
// Usage: npm run test:actions            (runs the scenarios with coverage, then lists)
//        node scripts/untested-actions.mjs <coverage dir>   (only lists, from coverage-final.json there)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
let dir = process.argv[2];
if (!dir) {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'actions-'));
  const args = [
    'jest',
    '--selectProjects',
    'ui',
    '--maxWorkers=2',
    '--coverage',
    `--coverageDirectory=${dir}`,
    '--coverageReporters=json',
    '--coverageThreshold={}',
    '--collectCoverageFrom=src/{entities,features,screens}/**/*.ts',
    '--collectCoverageFrom=!src/**/*.test.ts',
    '--collectCoverageFrom=!src/**/index.ts',
    '--collectCoverageFrom=!src/**/texts.ts',
  ];
  try {
    execFileSync('npx', args, { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
  } catch {
    console.error('scenarios failed: fix them first (the list needs a green run)');
    process.exit(1);
  }
}

const coverage = JSON.parse(fs.readFileSync(path.join(dir, 'coverage-final.json'), 'utf8'));
const untested = [];
for (const [file, data] of Object.entries(coverage)) {
  const source = fs.readFileSync(file, 'utf8').split('\n');
  for (const [id, fn] of Object.entries(data.fnMap)) {
    if (data.f[id] > 0) continue;
    // only the slice's own exported functions (actions and what they decide), not callbacks inside them
    const line = source[fn.decl.start.line - 1] ?? '';
    if (!/^export (async )?function |^export const \w+ = (async )?\(/.test(line)) continue;
    untested.push(`${path.relative(root, file)}:${fn.decl.start.line}  ${fn.name}`);
  }
}
untested.sort();
if (untested.length === 0) {
  console.log('every exported action of the slices is run by a scenario');
} else {
  console.log(`not run by any scenario (${untested.length}) — a scenario the user's way, or dead code to remove:`);
  for (const u of untested) console.log(`  ${u}`);
  process.exitCode = 1;
}

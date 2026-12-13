#!/usr/bin/env node
// npm run test:related — the tests of the code changed against HEAD (ARCHITECTURE.md «Тесты», TESTS_PLAN.md step 3),
// and the coverage of every changed file against the thresholds. Run by the Claude Code Stop hook (`--hook`): a red run
// exits 2 and its report goes back to Claude, which goes on with the turn.
//
// What a test runs on:
// - a module's test (`X.test.ts(x)`) — everything it imports, on and on;
// - a scenario (`*.screen.test.tsx`) — the files of its folder (and of its `// covers:`) and the UI they import (features, entities, shared),
//   but not through src/app (the whole app); in the core (db, ingest, stats…) only the files of the functions they
//   call — deeper, the core's own tests check it; its own imports too, the setup in tests/ not followed.
//   Scenarios of src/app — only its own files;
// - tests/app (the scenarios' setup and helpers) and jest.config.js — all the scenarios / everything.
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const HOOK = process.argv.includes('--hook');
const CACHE = path.join(ROOT, '.claude', 'related-tests.cache.json');
/** the most times in a row the hook keeps a turn going on the same red files */
const MAX_BLOCKS = 3;
/** ARCHITECTURE.md «Тесты»: lines / branches, % */
const LOGIC = { lines: 90, branches: 80 };
const UI = { lines: 80, branches: 70 };

process.chdir(ROOT);
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).split('\n').filter(Boolean);
const posix = (p) => p.split(path.sep).join('/');
const isTest = (f) => /\.test\.tsx?$/.test(f);
const isScenario = (f) => /\.screen\.test\.tsx$/.test(f);
const CODE = /\.(tsx?|js|json)$/;

// --- what changed ---------------------------------------------------------------------------------------------------
/** only comments or blank lines changed (a path in a comment): no test needed */
function commentsOnly(f) {
  if (!fs.existsSync(f) || !git('ls-files', f).length) return false;
  const lines = git('diff', '-U0', 'HEAD', '--', f).filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l));
  return lines.every((l) => /^[+-]\s*($|\/\/|\/\*|\*)/.test(l));
}
// --files=a,b — these instead of git's; --list — only say what would run
const FILES = process.argv
  .find((a) => a.startsWith('--files='))
  ?.slice(8)
  .split(',');
const LIST = process.argv.includes('--list');
const changed = [
  ...new Set(FILES ?? [...git('diff', '--name-only', 'HEAD'), ...git('ls-files', '--others', '--exclude-standard')]),
]
  .filter((f) => /^(src|tests|eslint-rules)\//.test(f) || f === 'jest.config.js')
  .filter((f) => CODE.test(f) || f === 'jest.config.js')
  .filter((f) => FILES || !commentsOnly(f));
if (!changed.length) process.exit(0);

const hash = crypto.createHash('sha1');
for (const f of changed.sort()) hash.update(f + '\0' + (fs.existsSync(f) ? fs.readFileSync(f) : '<deleted>'));
const key = hash.digest('hex');
const cache = (() => {
  try {
    return JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  } catch {
    return {};
  }
})();
if (!LIST && cache.key === key && (cache.ok || (HOOK && cache.blocks >= MAX_BLOCKS))) process.exit(0);
// the same files, already red: the same report, no new run
if (HOOK && !LIST && cache.key === key && cache.report) {
  fs.writeFileSync(CACHE, JSON.stringify({ ...cache, blocks: cache.blocks + 1 }));
  console.error(cache.report);
  process.exit(HOOK ? 2 : 1);
}

// --- the import graph -----------------------------------------------------------------------------------------------
const walk = (dir) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = posix(path.join(dir, e.name));
        return e.isDirectory() ? walk(p) : /\.(tsx?|js)$/.test(e.name) ? [p] : [];
      })
    : [];
const files = [...walk('src'), ...walk('tests'), ...walk('eslint-rules')];
const EXTS = ['', '.ts', '.tsx', '.js', '.json', '/index.ts', '/index.tsx', '/index.js'];
/** a file of the repo, or `missing:<path>` (a deleted file still imported), or null (a package) */
function resolve(from, spec) {
  let base;
  if (spec.startsWith('@/')) base = 'src/' + spec.slice(2);
  else if (spec.startsWith('@tests/')) base = 'tests/' + spec.slice(7);
  else if (spec.startsWith('.')) base = posix(path.join(path.dirname(from), spec));
  else return null;
  for (const e of EXTS) if (fs.existsSync(base + e) && fs.statSync(base + e).isFile()) return base + e;
  return 'missing:' + base;
}

// By names, not by files: `import { a } from '@/db/plans'` needs the file `a` comes from, not all of db/plans/index.ts
// re-exports (else seeds.ts, which takes two functions from it, would tie every scenario to the whole of db/plans).
// `import type` and `export type … from` are left out: a type is not run, tsc checks it
const IMPORT = /import\s+(?!type\s)([\w$*{}\s,]*?)\s*from\s*['"]([^'"]+)['"]/g;
const BARE = /import\s*['"]([^'"]+)['"]/g;
const CALL = /(?:require|import|jest\.mock|jest\.requireActual|jest\.requireMock)\(\s*['"]([^'"]+)['"]/g;
const REEXPORT = /export\s+(?!type\s)(?:\*(?:\s+as\s+([\w$]+))?|\{([^}]*)\})\s*from\s*['"]([^'"]+)['"]/g;
const OWN =
  /export\s+(?:declare\s+)?(?:default\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\*?|const|let|var|class|type|interface|enum)\s+([\w$]+)/g;
const OWN_LIST = /export\s+(?:type\s+)?\{([^}]*)\}(?!\s*from)/g;
/** `a, b as c, type d` → [[a, a], [b, c], [d, d]]: [the name there, the name here] */
const pairs = (list) =>
  list
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p && !p.startsWith('type '))
    .map((p) => {
      const [orig, as] = p.split(/\s+as\s+/);
      return [orig.trim(), (as ?? orig).trim()];
    });
function namesOf(clause) {
  if (/\*\s*as/.test(clause)) return ['*'];
  const braces = clause.match(/\{([^}]*)\}/);
  const names = braces ? pairs(braces[1]).map(([orig]) => orig) : [];
  if (
    clause
      .replace(/\{[^}]*\}/, '')
      .replace(/,/g, ' ')
      .trim()
  )
    names.push('default');
  return names;
}
const graph = new Map(
  files.map((f) => {
    const text = fs.readFileSync(f, 'utf8');
    const imports = [];
    const add = (spec, names) => {
      const target = resolve(f, spec);
      if (target) imports.push({ target, names });
    };
    for (const m of text.matchAll(IMPORT)) add(m[2], namesOf(m[1]));
    for (const m of text.matchAll(BARE)) add(m[1], ['*']);
    for (const m of text.matchAll(CALL)) add(m[1], ['*']);
    const reexports = [];
    for (const m of text.matchAll(REEXPORT)) {
      const target = resolve(f, m[3]);
      if (!target) continue;
      if (m[2] !== undefined) reexports.push({ target, map: new Map(pairs(m[2]).map(([o, as]) => [as, o])) });
      else reexports.push({ target, ns: m[1] ?? null, star: !m[1] });
    }
    const own = new Set([...text.matchAll(OWN)].map((m) => m[1]));
    for (const m of text.matchAll(OWN_LIST)) for (const [, as] of pairs(m[1])) own.add(as);
    if (/export\s+default\b/.test(text)) own.add('default');
    return [f, { imports, reexports, own }];
  }),
);
const exportsMemo = new Map();
/** every name a file exports, through its re-exports */
function exportsOf(f) {
  if (exportsMemo.has(f)) return exportsMemo.get(f);
  const out = new Set();
  exportsMemo.set(f, out);
  const info = graph.get(f);
  if (!info) return out;
  info.own.forEach((n) => out.add(n));
  for (const r of info.reexports) {
    if (r.map) r.map.forEach((_, as) => out.add(as));
    else if (r.ns) out.add(r.ns);
    else exportsOf(r.target).forEach((n) => n !== 'default' && out.add(n));
  }
  return out;
}
/**
 * the files `start` needs (all of each); `stop(f)` — counted, but what it imports is not followed; `shallow(f)` — its
 * re-exports are followed (to the file a name comes from), its own imports are not
 */
function closure(start, stop = () => false, shallow = () => false) {
  const found = new Map(); // a file → the file and name it was reached by (--why)
  const seen = new Set();
  const todo = start.map((f) => [f, '*', null]);
  while (todo.length) {
    const [f, name, from] = todo.shift();
    if (seen.has(f + '\0' + name)) continue;
    seen.add(f + '\0' + name);
    const first = !found.has(f);
    if (first) found.set(f, from && [from, name]);
    const info = graph.get(f);
    if (!info || stop(f)) continue;
    // its own code runs whatever is taken from it
    if (first && !shallow(f)) for (const i of info.imports) for (const n of i.names) todo.push([i.target, n, f]);
    for (const r of info.reexports) {
      if (name === '*') {
        if (r.map) r.map.forEach((orig) => todo.push([r.target, orig, f]));
        else todo.push([r.target, '*', f]);
      } else if (r.ns === name) todo.push([r.target, '*', f]);
      else if (r.map?.has(name)) todo.push([r.target, r.map.get(name), f]);
      else if (r.star && name !== 'default' && exportsOf(r.target).has(name)) todo.push([r.target, name, f]);
    }
  }
  return found;
}

// --- which tests ----------------------------------------------------------------------------------------------------
const tests = files.filter((f) => isTest(f) && (f.startsWith('src/') || f.startsWith('eslint-rules/')));
const HELPERS = /^tests\/app\//;
/** a scenario's setup (helpers, seeds): its change runs the scenario, but what it imports is not the screen's code */
const SETUP = /^tests\//;
const inApp = (f) => f.startsWith('src/app/');
/** the core (db, ingest, stats, …): a screen's code reaches the functions it calls there, not what those call in turn */
const isCore = (f) => f.startsWith('src/') && !/^src\/(app|screens|features|entities|shared)\//.test(f);
/**
 * `// covers: features/month-close, screens/category` at the top of a scenario: what it goes through besides its own
 * folder — the sheets and pages it opens through sheets.ts (ModalHost, src/app), which no import leads to
 */
const coversOf = (t) =>
  [...fs.readFileSync(t, 'utf8').matchAll(/^\/\/ covers: (.+)$/gm)].flatMap((m) =>
    m[1].split(',').map((c) => 'src/' + c.trim().replace(/\/$/, '')),
  );
function codeOf(t) {
  // the lint rules' tests hold code in strings (`import … from '@tests/app/app'`): only the rules are theirs
  if (t.startsWith('eslint-rules/')) return new Map(files.filter((f) => f.startsWith('eslint-rules/')).map((f) => [f]));
  if (!isScenario(t)) return closure([t]);
  const dir = path.dirname(t);
  if (dir === 'src/app') return closure([t, ...files.filter(inApp)], (f) => SETUP.test(f) || (f !== t && !inApp(f)));
  const own = files.filter((f) => !isTest(f) && [dir, ...coversOf(t)].some((d) => f === d || f.startsWith(d + '/')));
  return closure([t, ...own], (f) => SETUP.test(f) || inApp(f), isCore);
}
const keys = (f) => [
  f,
  'missing:' + f.replace(/\.(tsx?|js|json)$/, ''),
  'missing:' + f.replace(/\/index\.(tsx?|js)$/, ''),
];
const all = changed.includes('jest.config.js');
const allUi = changed.some((f) => HELPERS.test(f));
// --why=<test>: the chain of imports from the test to the first changed file it needs
const WHY = process.argv.find((a) => a.startsWith('--why='))?.slice(6);
// --orphans: the UI files no scenario reaches (their change would run none)
if (process.argv.includes('--orphans')) {
  const reached = new Set(tests.filter(isScenario).flatMap((t) => [...codeOf(t).keys()]));
  const ui = files.filter((f) => /^src\/(screens|features|entities|shared)\/.*\.tsx?$/.test(f) && !isTest(f));
  console.log(ui.filter((f) => !reached.has(f)).join('\n'));
  process.exit(0);
}
if (WHY) {
  const code = codeOf(WHY);
  const hit = changed.flatMap(keys).find((k) => code.has(k));
  const chain = [];
  for (let f = hit, by = null; f; [f, by] = code.get(f) ?? []) chain.unshift(by ? `${f} (${by})` : f);
  console.log(hit ? chain.join('\n  → ') : `${WHY} does not need ${changed.join(', ')}`);
  process.exit(0);
}
const selected = tests.filter((t) => {
  if (all || (allUi && t.endsWith('.tsx'))) return true;
  const code = codeOf(t);
  return changed.some((c) => keys(c).some((k) => code.has(k)));
});

// --- the coverage of the changed files ------------------------------------------------------------------------------
/** null — not checked (ARCHITECTURE.md «Тесты»: index, types, styles, texts, the native wrappers) */
function threshold(f) {
  if (!/^src\/.*\.tsx?$/.test(f) || isTest(f) || !fs.existsSync(f)) return null;
  const name = path.basename(f);
  if (/^(index|types?|styles|texts)\.tsx?$|\.styles\.ts$|\.d\.ts$|\.native\.tsx?$/.test(name)) return null;
  if (f.startsWith('src/native/')) return null;
  return f.endsWith('.tsx') || /^use[A-Z0-9]/.test(name) ? UI : LOGIC;
}
const checked = changed.filter((f) => threshold(f));
if (LIST) {
  console.log(`tests (${selected.length}):\n  ${selected.join('\n  ')}\ncoverage checked:\n  ${checked.join('\n  ')}`);
  process.exit(0);
}

// --- run ------------------------------------------------------------------------------------------------------------
const report = [];
let failedTests = 0;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'related-tests-'));
// the two projects apart (logic — ts-jest, ui — babel): each maps a file's statements and branches its own way, so
// Jest's merge of the two counts the same code twice and points at the wrong lines; their coverage is joined below
const PROJECTS = [
  ['logic', selected.filter((f) => !f.endsWith('.tsx'))],
  ['ui', selected.filter((f) => f.endsWith('.tsx'))],
].filter(([, tests]) => tests.length);
for (const [name, tests] of PROJECTS) {
  const args = ['jest', '--selectProjects', name, '--maxWorkers=2', '--silent', '--json'];
  args.push(`--outputFile=${tmp}/${name}.json`);
  if (checked.length)
    args.push(
      '--coverage',
      `--coverageDirectory=${tmp}/cov-${name}`,
      '--coverageReporters=json',
      '--coverageThreshold={}',
      `--collectCoverageFrom=${checked.length > 1 ? `{${checked.join(',')}}` : checked[0]}`,
    );
  spawnSync('npx', [...args, '--runTestsByPath', ...tests], { stdio: ['ignore', 'ignore', 'ignore'] });
  const strip = (s) => s.replace(/\u001b\[[0-9;]*m/g, '');
  let results;
  try {
    results = JSON.parse(fs.readFileSync(`${tmp}/${name}.json`, 'utf8'));
  } catch {
    report.push(`Jest did not run: try \`npx jest --selectProjects ${name} --runTestsByPath ${tests.join(' ')}\`.`);
  }
  for (const r of results?.testResults ?? []) {
    const file = posix(path.relative(ROOT, r.name));
    const failed = r.assertionResults.filter((a) => a.status === 'failed');
    if (r.status === 'failed' && !failed.length) {
      failedTests++;
      report.push(`✕ ${file}: ${strip(r.message).trim().split('\n').slice(0, 4).join(' / ')}`);
    }
    for (const a of failed) {
      failedTests++;
      const first = strip(a.failureMessages[0] ?? '')
        .trim()
        .split('\n')
        .filter(Boolean)
        .slice(0, 3)
        .join(' / ');
      report.push(`✕ ${file} › ${a.fullName}: ${first}`);
    }
  }
}

/**
 * A file's coverage joined over the projects that ran it: a line — any statement starting on it run in either; a
 * branch — by its line, kind and place among that line's branches of the kind (the two transforms differ in columns).
 */
function joined(abs) {
  const lines = new Map();
  const branches = new Map();
  for (const [name] of PROJECTS) {
    let c;
    try {
      c = JSON.parse(fs.readFileSync(`${tmp}/cov-${name}/coverage-final.json`, 'utf8'))[abs];
    } catch {
      continue;
    }
    // collected but not loaded by this project's tests: all zeros, not a verdict
    if (!c || !Object.values(c.s).some(Boolean)) continue;
    for (const [id, n] of Object.entries(c.s)) {
      const l = c.statementMap[id].start.line;
      lines.set(l, (lines.get(l) ?? 0) + n);
    }
    const all = Object.entries(c.b)
      .flatMap(([id, ns]) =>
        ns.map((n, i) => ({ n, type: c.branchMap[id].type, loc: c.branchMap[id].locations[i] ?? c.branchMap[id].loc })),
      )
      .filter((b) => b.loc?.start.line != null)
      .sort((a, b) => a.loc.start.line - b.loc.start.line || a.loc.start.column - b.loc.start.column);
    const seen = new Map();
    for (const b of all) {
      const at = `${b.loc.start.line}:${b.type}`;
      const i = seen.get(at) ?? 0;
      seen.set(at, i + 1);
      const k = `${at}#${i}`;
      branches.set(k, { line: b.loc.start.line, n: (branches.get(k)?.n ?? 0) + b.n });
    }
  }
  if (!lines.size) return null;
  const pct = (covered, all) => (all ? Math.round((covered / all) * 10000) / 100 : 100);
  const bs = [...branches.values()];
  return {
    lines: pct([...lines.values()].filter(Boolean).length, lines.size),
    branches: pct(bs.filter((b) => b.n).length, bs.length),
    missed: [
      ...new Set([...[...lines].filter(([, n]) => !n).map(([l]) => l), ...bs.filter((b) => !b.n).map((b) => b.line)]),
    ],
  };
}

const low = [];
for (const f of checked) {
  const t = threshold(f);
  const c = joined(path.join(ROOT, f));
  if (!c) {
    low.push(`${f}: no test runs it (lines 0% < ${t.lines}%) — write its test (ARCHITECTURE.md «Тесты»)`);
    continue;
  }
  if (c.lines >= t.lines && c.branches >= t.branches) continue;
  const at = c.missed
    .sort((a, b) => a - b)
    .slice(0, 15)
    .join(', ');
  low.push(
    `${f}: lines ${c.lines}% (≥ ${t.lines}), branches ${c.branches}% (≥ ${t.branches}); not covered at lines ${at}`,
  );
}
fs.rmSync(tmp, { recursive: true, force: true });

// --- the report -----------------------------------------------------------------------------------------------------
const ok = !report.length && !low.length;

fs.mkdirSync(path.dirname(CACHE), { recursive: true });
if (ok) {
  fs.writeFileSync(CACHE, JSON.stringify({ key, ok }));
  console.log(`related tests: ${selected.length} files passed; coverage ok for ${checked.length} changed files`);
  process.exit(0);
}
const out = [
  `related tests of ${changed.length} changed files: ${selected.length} test files, ${failedTests} failed`,
  ...report,
  ...(low.length ? ['coverage below the thresholds (ARCHITECTURE.md «Тесты»):', ...low.map((l) => '  ' + l)] : []),
  'Fix them, or say why not; rerun: npm run test:related',
].join('\n');
fs.writeFileSync(CACHE, JSON.stringify({ key, ok, blocks: 1, report: out }));
console.error(out);
process.exit(HOOK ? 2 : 1);

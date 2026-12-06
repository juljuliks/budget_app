// A test lives beside the code it checks (ARCHITECTURE.md «Тесты»): a module's test is named after its neighbour,
// a scenario (the whole app) is `<topic>.screen.test.tsx` in the folder of the screen it starts on; the app's code
// imports no tests; a test left in tests/ is never run (Jest looks in src/).
const fs = require('fs');
const path = require('path');

const TEST = /\.test\.tsx?$/;
const SCREEN = /\.screen\.test\.tsx?$/;
/** where a scenario may live: a screen's folder, or what is no one screen's */
const SCENARIO_DIR = /^src\/(screens\/[^/]+|app|ingest|notifications)$/;
/** the helper that renders the whole app: a test using it is a scenario */
const OPEN_APP = /^@tests\/app\/app$/;

const posix = (p) => p.split(path.sep).join('/');

/** the first part of a module test's name is a neighbour: X.ts / X.tsx, a folder X, or the folder it is in */
function hasNeighbour(dir, base) {
  if (path.basename(dir) === base) return true;
  return (
    ['.ts', '.tsx', '.js'].some((e) => fs.existsSync(path.join(dir, base + e))) || fs.existsSync(path.join(dir, base))
  );
}

module.exports = {
  meta: {
    type: 'problem',
    docs: { description: 'A test lives beside the code it checks; the app does not import tests' },
    schema: [],
  },
  create(context) {
    const file = context.filename;
    const rel = posix(path.relative(context.cwd, file));
    const name = path.basename(file);
    const isTest = TEST.test(name);

    if (!isTest) {
      // the app's code: no tests and no test helpers
      const check = (node, source) => {
        if (typeof source !== 'string') return;
        if (source.startsWith('@tests/') || /\.test(\.tsx?)?$/.test(source))
          context.report({ node, message: `The app imports a test or a test helper (${source}): only tests do.` });
      };
      return {
        ImportDeclaration: (node) => check(node, node.source.value),
        ExportAllDeclaration: (node) => check(node, node.source.value),
        ExportNamedDeclaration: (node) => node.source && check(node, node.source.value),
      };
    }

    const report = (node, message) => context.report({ node, message });
    return {
      Program(node) {
        if (rel.startsWith('tests/')) {
          report(node, 'A test in tests/ is never run: put it beside the code it checks (ARCHITECTURE.md «Тесты»).');
          return;
        }
        const dir = posix(path.relative(context.cwd, path.dirname(file)));
        if (SCREEN.test(name)) {
          if (!name.endsWith('.tsx')) report(node, 'A scenario renders the app: `<topic>.screen.test.tsx`.');
          else if (!SCENARIO_DIR.test(dir))
            report(
              node,
              'A scenario lives in the folder of the screen it starts on (src/screens/<screen>/), or in src/app, src/ingest, src/notifications.',
            );
          return;
        }
        const base = name.split('.')[0];
        if (!hasNeighbour(path.dirname(file), base))
          report(
            node,
            `No ${base}.ts(x) or ${base}/ beside this test: name it after the module it checks (X.test.ts, X.<topic>.test.ts), or make it a scenario (*.screen.test.tsx).`,
          );
      },
      ImportDeclaration(node) {
        if (!SCREEN.test(name) && OPEN_APP.test(node.source.value))
          report(node, 'This test renders the whole app: it is a scenario — `<topic>.screen.test.tsx`.');
      },
    };
  },
};

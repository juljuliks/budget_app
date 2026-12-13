// The database an end-to-end flow starts from (tests/e2e/run.sh), written to a file to push to the emulator: the
// flow's own (SEEDS, by its name), else `base` ("Покупки" with this month's operations of merchants of its own — ZARA,
// HM —, a hand-picked one — WOLT — and past ones; "Одежда", "Техника" to move them to; "Пустая" with past ones only).
// Usage: npx tsc -p tests/e2e && node dist-e2e/tests/e2e/seed.js <flow> out.db
import fs from 'fs';
import { openDatabase } from '../../src/db/driver';
import { closeDb, useDb } from '../../src/db';
import { setRatesFetcher } from '../../src/fx/nbg';
import { base, done, empty, lateFund, longList, planned } from './seeds';

setRatesFetcher(async () => []);

/**
 * Databases written by an older version and kept as files (tests/e2e/fixtures): the flow starts from the file as it is.
 * v1.0.141.db — schema 64, made by that version's own code (its `planned`, a fund, a subscription, a split operation
 * with a note): `git worktree add <dir> v1.0.141`, the script in tests/e2e/fixtures/README.md.
 */
const FIXTURES: Record<string, string> = {
  upgrade: 'tests/e2e/fixtures/v1.0.141.db',
};

/** Databases of their own, by flow name; any other flow starts from `base`. */
const SEEDS: Record<string, () => Promise<void>> = {
  'sms-receive': empty,
  'fund-late': lateFund,
  'year-report': planned,
  'long-list': longList,
  back: planned,
  'long-press': planned,
};

async function main(flow: string, out: string) {
  if (fs.existsSync(out)) fs.unlinkSync(out);
  if (FIXTURES[flow]) {
    fs.copyFileSync(FIXTURES[flow], out);
    console.log(`e2e database for ${flow}: ${out} (${FIXTURES[flow]})`);
    return;
  }
  await useDb(openDatabase(out));
  await (SEEDS[flow] ?? base)();
  await done();
  await closeDb();
  console.log(`e2e database for ${flow}: ${out}`);
}

main(process.argv[2] ?? 'base', process.argv[3] ?? 'e2e.db').catch((e) => {
  console.error(e);
  process.exit(1);
});

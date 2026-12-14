// After a flow (tests/e2e/run.sh): what the database pulled from the emulator must hold.
// Usage: node dist-e2e/tests/e2e/verify.js <flow name> app.db
import Database from 'better-sqlite3';
import { MIGRATIONS } from '../../src/db/migrations';

const [flow, file] = process.argv.slice(2);
// a copy pulled from the emulator (with its -wal next to it): opened writable so the WAL is read
const db = new Database(file);
const failures: string[] = [];
function expect(what: string, actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    failures.push(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

/** the category a merchant gives its new operations (null: none) */
const ruleOf = (merchant: string) =>
  (
    db
      .prepare(
        "SELECT c.name FROM merchant_rules r JOIN categories c ON c.id = r.category_id WHERE r.match_type = 'exact' AND r.pattern = ?",
      )
      .get(merchant) as { name: string } | undefined
  )?.name ?? null;

switch (flow) {
  case 'sms-receive':
    expect(
      "only the bank's SMS: two operations",
      db
        .prepare(
          'SELECT raw_merchant AS m, kind, amount_minor AS a, category_id AS c, seen_at FROM transactions ORDER BY occurred_at',
        )
        .all(),
      [
        { m: 'LONGSHOP', kind: 'purchase', a: 3300, c: null, seen_at: null },
        { m: 'NEWSHOP', kind: 'purchase', a: 1200, c: null, seen_at: null },
      ],
    );
    expect(
      'the long SMS whole: its parts joined',
      (
        db.prepare("SELECT raw_sms AS t FROM transactions WHERE raw_merchant = 'LONGSHOP'").get() as { t: string }
      ).t.endsWith('block the card in the TBC app right away.'),
      true,
    );
    break;
  case 'import': {
    const imported = db
      .prepare(
        `SELECT t.raw_merchant AS m, t.kind, t.amount_minor AS a, c.name AS category, t.seen_at IS NOT NULL AS seen FROM transactions t
        LEFT JOIN categories c ON c.id = t.category_id WHERE t.sms_hash NOT LIKE 'manual:%' ORDER BY t.occurred_at`,
      )
      .all();
    expect("the 3 operations, once, read, the merchant's category applied", imported, [
      { m: 'SPAR', kind: 'purchase', a: 1100, category: 'Продукты', seen: 1 },
      { m: 'CARREFOUR', kind: 'purchase', a: 2200, category: null, seen: 1 },
      { m: 'NINO B', kind: 'transfer', a: 3300, category: null, seen: 1 },
    ]);
    break;
  }
  case 'import-denied':
  case 'import-empty':
    expect(
      'nothing imported',
      db.prepare("SELECT count(*) AS n FROM transactions WHERE sms_hash NOT LIKE 'manual:%'").get(),
      { n: 0 },
    );
    break;
  case 'notification-buttons':
  case 'notification-open': {
    const want = flow === 'notification-buttons' ? 'Продукты' : 'Кафе и рестораны';
    expect(
      'NEWSHOP: the category picked, following its merchant',
      db
        .prepare(
          "SELECT c.name AS c, t.category_source AS s FROM transactions t JOIN categories c ON c.id = t.category_id WHERE t.raw_merchant = 'NEWSHOP'",
        )
        .get(),
      { c: want, s: 'rule' },
    );
    expect('the merchant got it', ruleOf('NEWSHOP'), want);
    break;
  }
  case 'upgrade':
  case 'restore': {
    // v1.0.141's database (schema 64) migrated by this build on the device — the app's own (upgrade) or restored from
    // a copy (restore): nothing lost
    const one = (sql: string) => db.prepare(sql).get();
    expect('migrated to the current schema', one('PRAGMA user_version'), { user_version: MIGRATIONS.length });
    expect('every operation, every amount', one('SELECT count(*) AS n, sum(amount_minor) AS s FROM transactions'), {
      n: 31,
      s: 737000,
    });
    expect(
      'the split operation: its note and its part',
      one(
        "SELECT t.note, t.amount_minor AS a, p.amount_minor AS part, c.name AS cat FROM transactions t JOIN transaction_parts p ON p.tx_id = t.id JOIN categories c ON c.id = p.category_id WHERE t.raw_merchant = 'MEGAMART'",
      ),
      { note: 'носки и молоко', a: 5000, part: 2000, cat: 'Одежда' },
    );
    expect(
      'the subscription: monthly, its day',
      one(
        "SELECT name, amount_minor AS a, period_unit AS unit, due FROM recurring_payments WHERE merchant_key = 'NETFLIX.COM'",
      ),
      { name: 'Netflix', a: 3000, unit: 'month', due: '2027-01-10' },
    );
    expect(
      'the fund',
      one('SELECT c.name, f.target_minor AS t, f.due FROM funds f JOIN categories c ON c.id = f.category_id'),
      { name: 'Одежда', t: 60000, due: '2027-02-28' },
    );
    expect('the plans of both months', db.prepare('SELECT ym, count(*) AS n FROM plan_items GROUP BY ym').all(), [
      { ym: '2026-11', n: 3 },
      { ym: '2026-12', n: 5 },
    ]);
    expect("the merchants' categories", [ruleOf('SPAR'), ruleOf('ZARA')], ['Продукты', 'Одежда']);
    // 78–79: the fund made before has nothing to put back; 🔒 of both months is the settings' (10 %, none in November)
    expect('the fund: nothing it replaced', one('SELECT replaced FROM funds'), { replaced: null });
    expect(
      "🔒: the settings', not the months' own",
      db.prepare('SELECT ym, locked_pct AS pct, locked_own AS own FROM plan_months ORDER BY ym').all(),
      [
        { ym: '2026-11', pct: null, own: 0 },
        { ym: '2026-12', pct: 10, own: 0 },
      ],
    );
    break;
  }
  case 'long-list':
    expect(
      'the two moved to «Такси», the rest in «Продукты»',
      db
        .prepare(
          "SELECT c.name, count(*) AS n, group_concat(CASE WHEN c.name = 'Такси' THEN t.raw_merchant END) AS moved FROM transactions t JOIN categories c ON c.id = t.category_id GROUP BY c.name ORDER BY c.name",
        )
        .all(),
      [
        { name: 'Продукты', n: 118, moved: null },
        { name: 'Такси', n: 2, moved: 'SHOP119,SHOP120' },
      ],
    );
    break;
  case 'long-press':
    expect(
      "«🚕 Такси» in this month's plan: what it spent",
      db
        .prepare(
          "SELECT p.limit_minor AS a FROM plan_items p JOIN categories c ON c.id = p.category_id WHERE c.name = 'Такси' AND p.ym = strftime('%Y-%m', 'now', 'localtime')",
        )
        .get(),
      { a: 6000 },
    );
    break;
  case 'back':
  case 'lock-start':
  case 'fund-late':
  case 'year-report':
    // the screens only: the database isn't touched
    break;
  default:
    failures.push(`unknown flow ${flow}`);
}

if (failures.length) {
  console.error(`✕ ${flow}\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(`✓ ${flow}: the database is as expected`);

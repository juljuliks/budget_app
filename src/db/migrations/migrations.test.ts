import { openDatabase } from '@/db/driver';
import { migrate, getSchemaVersion, MIGRATIONS } from '@/db/migrations';

describe('migrations', () => {
  test('fresh DB gets full schema, seed categories and version', async () => {
    const db = openDatabase(':memory:');
    await migrate(db);
    expect(await getSchemaVersion(db)).toBe(MIGRATIONS.length);
    const { n } = (await db.get<{ n: number }>('SELECT count(*) AS n FROM categories'))!;
    expect(n).toBe(13); // with the system ones: "Между своими картами", "Подписки" (seeded, made system)
    const tables = (await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")).map(
      (r) => r.name,
    );
    expect(tables).toEqual(expect.arrayContaining(['categories', 'merchant_rules', 'transactions', 'category_usage']));
  });

  test("the operations' indexes: by category, by merchant and date, the refunds; the lookups use them", async () => {
    const db = openDatabase(':memory:');
    await migrate(db);
    const indexes = (
      await db.all<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'transactions'",
      )
    ).map((r) => r.name);
    expect(indexes).toEqual(
      expect.arrayContaining(['idx_tx_occurred', 'idx_tx_category', 'idx_tx_merchant_occurred', 'idx_tx_kind_refund']),
    );
    expect(indexes).not.toContain('idx_tx_merchant');
    const plan = async (sql: string) =>
      (await db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`)).map((r) => r.detail).join('; ');
    expect(await plan('SELECT id FROM transactions WHERE category_id = 3')).toContain('idx_tx_category');
    expect(await plan("SELECT id FROM transactions WHERE merchant_key = 'x' ORDER BY occurred_at DESC")).toContain(
      'idx_tx_merchant_occurred',
    );
    expect(await plan("SELECT id FROM transactions WHERE kind = 'refund' AND refund_settled_at IS NULL")).toContain(
      'idx_tx_kind_refund',
    );
  });

  test('running twice is a no-op', async () => {
    const db = openDatabase(':memory:');
    await migrate(db);
    await migrate(db);
    const { n } = (await db.get<{ n: number }>('SELECT count(*) AS n FROM categories'))!;
    expect(n).toBe(13); // with the system ones: "Между своими картами", "Подписки" (seeded, made system)
  });

  test('upgrades a legacy DB created from the old schema.sql (user_version 0, no category_usage)', async () => {
    const db = openDatabase(':memory:');
    await db.run(
      'CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, emoji TEXT, sort_order INTEGER DEFAULT 0, is_archived INTEGER DEFAULT 0)',
    );
    await db.run("INSERT INTO categories (name, emoji, sort_order) VALUES ('Продукты', '🛒', 1)");
    await migrate(db);
    const { n } = (await db.get<{ n: number }>('SELECT count(*) AS n FROM categories'))!;
    expect(n).toBe(13); // with the system ones: "Между своими картами", "Подписки" (seeded, made system)
    expect(await db.get("SELECT name FROM sqlite_master WHERE name = 'category_usage'")).toBeDefined();
  });

  test('migration 8: rule-assigned transfers become uncategorized, manual choices and purchases stay', async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 7));
    const add = (kind: string, source: string | null, hash: string) =>
      db.run(
        `INSERT INTO transactions (bank, kind, amount_minor, currency, merchant_key, category_id, category_source, occurred_at, raw_sms, sms_hash)
        VALUES ('TBC', ?, 100, 'GEL', 'MC GOLD', ?, ?, 1, '', ?)`,
        [kind, source ? 1 : null, source, hash],
      );
    await add('transfer', 'rule', 'a');
    await add('transfer', 'user', 'b');
    await add('purchase', 'rule', 'c');
    await migrate(db);
    expect(await db.all('SELECT kind, category_id, category_source FROM transactions ORDER BY sms_hash')).toEqual([
      { kind: 'transfer', category_id: null, category_source: null },
      { kind: 'transfer', category_id: 1, category_source: 'user' },
      { kind: 'purchase', category_id: 1, category_source: 'rule' },
    ]);
  });

  test('migration 9: card names stop being merchants, deposits get the sender, card rules are dropped', async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 8));
    const add = (kind: string, sms: string, source: string | null, hash: string) =>
      db.run(
        `INSERT INTO transactions (bank, kind, amount_minor, currency, raw_merchant, merchant_key, category_id, category_source, occurred_at, raw_sms, sms_hash)
        VALUES ('tbc', ?, 100, 'GEL', 'MC GOLD', 'MC GOLD', ?, ?, 1, ?, ?)`,
        [kind, source ? 1 : null, source, sms, hash],
      );
    await add('deposit', 'Deposit Money: 1.00 GEL\nMC GOLD\n03/10/2026\nDEMID RIABOV', 'rule', 'a');
    await add('transfer', 'Money Transfer:\n1.00 GEL\nMC GOLD\n02/10/2026', 'user', 'b');
    await db.run(
      "INSERT INTO merchant_rules (match_type, pattern, category_id, created_at) VALUES ('exact', 'MC GOLD', 1, 0), ('exact', 'SPAR', 1, 0)",
    );
    await migrate(db);
    expect(
      await db.all('SELECT kind, raw_merchant, merchant_key, category_id FROM transactions ORDER BY sms_hash'),
    ).toEqual([
      // (migration 27: a deposit without a category goes to "Пополнение счёта")
      { kind: 'deposit', raw_merchant: 'DEMID RIABOV', merchant_key: 'DEMID RIABOV', category_id: expect.any(Number) },
      { kind: 'transfer', raw_merchant: null, merchant_key: null, category_id: 1 },
    ]);
    expect(await db.all('SELECT pattern FROM merchant_rules')).toEqual([{ pattern: 'SPAR' }]);
  });

  test("migration 15: manual picks equal to the merchant's category follow the merchant, others stay manual", async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 14));
    await db.run(
      "INSERT INTO merchant_rules (match_type, pattern, category_id, created_at) VALUES ('exact', 'SPAR', 1, 0)",
    );
    const add = (merchant: string, category: number, kind: string, hash: string) =>
      db.run(
        `INSERT INTO transactions (bank, kind, amount_minor, currency, merchant_key, category_id, category_source, occurred_at, raw_sms, sms_hash)
        VALUES ('TBC', ?, 100, 'GEL', ?, ?, 'user', 1, '', ?)`,
        [kind, merchant, category, hash],
      );
    await add('SPAR', 1, 'purchase', 'a'); // made SPAR's category: now follows it
    await add('SPAR', 2, 'purchase', 'b'); // another category for this one only
    await add('WOLT', 1, 'purchase', 'c'); // merchant without a category
    await add('SPAR', 1, 'transfer', 'd'); // transfers never follow a merchant
    await migrate(db);
    expect(
      (await db.all<{ category_source: string }>('SELECT category_source FROM transactions ORDER BY sms_hash')).map(
        (r) => r.category_source,
      ),
    ).toEqual(['rule', 'user', 'user', 'user']);
  });

  test("migration 31: a manual operation's description moves into its note (before a note it had), a bank one's merchant stays", async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 30));
    const add = (bank: string, merchant: string | null, note: string | null, hash: string) =>
      db.run(
        `INSERT INTO transactions (bank, kind, amount_minor, currency, raw_merchant, note, occurred_at, raw_sms, sms_hash, search_text)
        VALUES (?, 'purchase', 100, 'GEL', ?, ?, 1, '', ?, 'x')`,
        [bank, merchant, note, hash],
      );
    await add('manual', 'Рынок', null, 'a');
    await add('manual', 'Рынок', 'для дачи', 'b');
    await add('manual', null, 'кофе', 'c');
    await add('TBC', 'SPAR', 'вино', 'd');
    await migrate(db);
    expect(
      await db.all('SELECT raw_merchant AS m, note, search_text AS s FROM transactions ORDER BY sms_hash'),
    ).toEqual([
      { m: null, note: 'Рынок', s: null },
      { m: null, note: 'Рынок\nдля дачи', s: null },
      { m: null, note: 'кофе', s: 'x' },
      { m: 'SPAR', note: 'вино', s: 'x' },
    ]);
  });

  test('a failing migration is rolled back and version is not bumped', async () => {
    const db = openDatabase(':memory:');
    const broken = [...MIGRATIONS, ['CREATE TABLE extra (id INTEGER)', 'NOT VALID SQL']];
    // not .toThrow(): better-sqlite3 errors come from another realm and fail Jest's instanceof Error check
    await expect(migrate(db, broken)).rejects.toHaveProperty('message', expect.stringContaining('syntax error'));
    expect(await getSchemaVersion(db)).toBe(MIGRATIONS.length);
    expect(await db.get("SELECT name FROM sqlite_master WHERE name = 'extra'")).toBeUndefined();
  });
  test("migration 19: merchant groups are gone, each member keeps the group's category; operations stay", async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 18));
    await db.run(`INSERT INTO transactions (bank, kind, amount_minor, currency, merchant_key, category_id, category_source, occurred_at, raw_sms, sms_hash)
      VALUES ('TBC', 'purchase', 100, 'GEL', 'SPAR VAKE', 2, 'rule', 1, '', 'a')`);
    await db.run("INSERT INTO merchant_groups (id, name, created_at) VALUES (1, 'SPAR', 0), (2, 'NO CATEGORY', 0)");
    await db.run(
      "INSERT INTO merchant_group_members (merchant_key, group_id) VALUES ('SPAR VAKE', 1), ('SPAR SABURTALO', 1), ('X', 2)",
    );
    await db.run(
      "INSERT INTO merchant_rules (match_type, pattern, category_id, created_at) VALUES ('exact', 'group:1', 2, 5), ('exact', 'WOLT', 3, 5)",
    );
    await migrate(db);
    expect(await db.all('SELECT pattern, category_id FROM merchant_rules ORDER BY pattern')).toEqual([
      { pattern: 'SPAR SABURTALO', category_id: 2 },
      { pattern: 'SPAR VAKE', category_id: 2 },
      { pattern: 'WOLT', category_id: 3 },
    ]);
    expect(await db.get("SELECT name FROM sqlite_master WHERE name LIKE 'merchant_group%'")).toBeUndefined();
    expect(await db.get('SELECT merchant_key, category_id, category_source FROM transactions')).toEqual({
      merchant_key: 'SPAR VAKE',
      category_id: 2,
      category_source: 'rule',
    });
  });

  test('migration 24: a refund settled on a reduced purchase gives it its amount back and counts by itself again', async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 23));
    const add = async (kind: string, amount: number, category: number | null, hash: string) =>
      (
        await db.run(
          `INSERT INTO transactions (bank, kind, amount_minor, currency, merchant_key, category_id, category_source, occurred_at, raw_sms, sms_hash)
        VALUES ('TBC', ?, ?, 'GEL', 'ZARA', ?, ?, 1, '', ?)`,
          [kind, amount, category, category ? 'user' : null, hash],
        )
      ).lastInsertRowid;
    // 1000 bought, 300 returned: the purchase was reduced to 700
    const purchase = await add('purchase', 700, 8, 'p');
    const reduced = await add('refund', 300, null, 'r1');
    await db.run('UPDATE transactions SET refund_settled_at = 5, refund_target_id = ? WHERE id = ?', [
      purchase,
      reduced,
    ]);
    // a full refund: its purchase was deleted
    const full = await add('refund', 500, null, 'r2');
    await db.run('UPDATE transactions SET refund_settled_at = 5, refund_target_id = 999 WHERE id = ?', [full]);
    await migrate(db);
    const row = (id: number) =>
      db.get<{ amount_minor: number; category_id: number | null; refund_settled_at: number | null }>(
        'SELECT amount_minor, category_id, refund_settled_at FROM transactions WHERE id = ?',
        [id],
      );
    expect(await row(purchase)).toEqual({ amount_minor: 1000, category_id: 8, refund_settled_at: null });
    expect(await row(reduced)).toEqual({ amount_minor: 300, category_id: 8, refund_settled_at: null });
    expect(await row(full)).toEqual({ amount_minor: 500, category_id: null, refund_settled_at: 5 });
  });
  test('migration 38: the months before this one are closed — the leftover as the switch had it, the contributions as planned', async () => {
    jest.useFakeTimers({ now: new Date('2026-10-15T12:00:00'), advanceTimers: true });
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 37));
    await db.run(
      "INSERT INTO plan_months (ym, budget_minor, to_savings) VALUES ('2026-08', 100000, 0), ('2026-09', 100000, 1), ('2026-10', 100000, 1)",
    );
    await db.run(
      "INSERT INTO plan_items (ym, category_id, limit_minor, kind) VALUES ('2026-09', 1, 5000, 'fund'), ('2026-10', 1, 6000, 'fund')",
    );
    await migrate(db);
    jest.useRealTimers();
    expect(
      await db.all('SELECT ym, rest_choice, closed_at IS NOT NULL AS closed FROM month_closes ORDER BY ym'),
    ).toEqual([
      { ym: '2026-08', rest_choice: 'keep', closed: 1 },
      { ym: '2026-09', rest_choice: 'savings', closed: 1 },
    ]);
    expect(await db.all('SELECT ym, saved_minor FROM fund_confirms')).toEqual([{ ym: '2026-09', saved_minor: 5000 }]);
  });

  test('migration 40: "Сбережения" is gone — its operations, a split\'s part, rules and merchants in "Между своими картами"', async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 39));
    const id = async (system: string) =>
      (await db.get<{ id: number }>('SELECT id FROM categories WHERE system = ?', [system]))!.id;
    const savings = await id('savings');
    const own = await id('own');
    const tx = (key: string, category: number) =>
      db.run(
        `INSERT INTO transactions (bank, kind, amount_minor, currency, merchant_key, category_id, category_source, occurred_at, raw_sms, sms_hash)
        VALUES ('tbc', 'transfer', 10000, 'GEL', ?, ?, 'user', 0, '', ?)`,
        [key, category, key],
      );
    await tx('DEPOSIT', savings);
    await tx('SPLIT', 1);
    await db.run('INSERT INTO transaction_parts (tx_id, category_id, amount_minor) VALUES (2, ?, 4000)', [savings]);
    await db.run(
      "INSERT INTO merchant_rules (match_type, pattern, category_id, created_at) VALUES ('exact', 'DEPOSIT', ?, 0)",
      [savings],
    );
    await db.run('INSERT INTO category_usage (category_id, usage_count) VALUES (?, 3)', [savings]);
    await migrate(db);
    expect(await db.get("SELECT 1 FROM categories WHERE system = 'savings'")).toBeUndefined();
    expect(await db.all('SELECT merchant_key, category_id FROM transactions ORDER BY id')).toEqual([
      { merchant_key: 'DEPOSIT', category_id: own },
      { merchant_key: 'SPLIT', category_id: 1 },
    ]);
    expect(await db.all('SELECT tx_id, category_id, amount_minor FROM transaction_parts')).toEqual([
      { tx_id: 2, category_id: own, amount_minor: 4000 },
    ]);
    expect(await db.all('SELECT pattern, category_id FROM merchant_rules')).toEqual([
      { pattern: 'DEPOSIT', category_id: own },
    ]);
    expect(await db.get('SELECT usage_count FROM category_usage WHERE category_id = ?', [own])).toEqual({
      usage_count: 3,
    });
  });

  test('migration 42: "Подписки" is no longer a system category — repeating payments on, its subscriptions its own', async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 41));
    const subs = (await db.get<{ id: number }>("SELECT id FROM categories WHERE system = 'subs'"))!.id;
    await db.run(
      "INSERT INTO subscriptions (merchant_key, name, amount_minor, currency, since_ym, created_at) VALUES ('NETFLIX.COM', 'Netflix', 3000, 'GEL', '2026-10', 0)",
    );
    await migrate(db, MIGRATIONS.slice(0, 42));
    expect(await db.get('SELECT system, recurring FROM categories WHERE id = ?', [subs])).toEqual({
      system: null,
      recurring: 1,
    });
    await migrate(db);
    expect(await db.get('SELECT category_id FROM recurring_payments')).toEqual({ category_id: subs });
    expect(await db.get('SELECT count(*) AS n FROM categories WHERE recurring = 1')).toEqual({ n: 1 });
  });

  test('migration 65: "Подписки" a system category again — the one with the most subscriptions; another\'s move to it; no impulse, no fund', async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 64));
    const subs = (await db.get<{ id: number }>("SELECT id FROM categories WHERE name = 'Подписки'"))!.id;
    const ins = (await db.run("INSERT INTO categories (name, by_merchant, impulse) VALUES ('Страховки', 1, 1)"))
      .lastInsertRowid;
    await db.run('UPDATE categories SET impulse = 1 WHERE id = ?', [subs]);
    const pay = (merchant: string, c: number) =>
      db.run(
        "INSERT INTO recurring_payments (category_id, merchant_key, name, amount_minor, currency, period_months, period_unit, since_ym, created_at) VALUES (?, ?, ?, 100, 'GEL', 1, 'month', '2026-10', 0)",
        [c, merchant, merchant],
      );
    await pay('NETFLIX', subs);
    await pay('SPOTIFY', subs);
    await pay('AIG', ins);
    await db.run(
      "INSERT INTO merchant_rules (match_type, pattern, category_id, created_at) VALUES ('exact', 'AIG', ?, 0)",
      [ins],
    );
    await db.run(
      "INSERT INTO funds (category_id, target_minor, currency, due, start_minor, since_ym) VALUES (?, 1000, 'GEL', '2027-01-31', 0, '2026-01')",
      [subs],
    );
    await migrate(db);
    expect(await db.get('SELECT system, by_merchant, impulse FROM categories WHERE id = ?', [subs])).toEqual({
      system: 'subs',
      by_merchant: 1,
      impulse: 0,
    });
    expect(await db.get('SELECT system, by_merchant FROM categories WHERE id = ?', [ins])).toEqual({
      system: null,
      by_merchant: 0,
    });
    expect(await db.all('SELECT DISTINCT category_id FROM recurring_payments')).toEqual([{ category_id: subs }]);
    expect(await db.get("SELECT category_id FROM merchant_rules WHERE pattern = 'AIG'")).toEqual({ category_id: subs });
    expect((await db.get<{ c: string | null }>('SELECT closed_ym AS c FROM funds'))!.c).not.toBeNull();
  });

  test("migration 43: the tables renamed to repeating payments, a saving's sub_id → payment_id; one renamed before — left as it is", async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 42));
    await db.run(
      "INSERT INTO subscriptions (merchant_key, name, amount_minor, currency, since_ym, created_at) VALUES ('ICLOUD', 'iCloud+', 10000, 'GEL', '2026-10', 0)",
    );
    await db.run("INSERT INTO sub_savings (id, sub_id, since_ym, start_minor) VALUES (3, 1, '2026-10', 500)");
    await db.run("INSERT INTO sub_contributions (saving_id, ym, minor) VALUES (3, '2026-10', 900)");
    await migrate(db);
    expect(await db.get('SELECT name FROM recurring_payments')).toEqual({ name: 'iCloud+' });
    expect(await db.get('SELECT id, payment_id, start_minor FROM payment_savings')).toEqual({
      id: 3,
      payment_id: 1,
      start_minor: 500,
    });
    expect(await db.get('SELECT minor FROM payment_contributions')).toEqual({ minor: 900 });

    const early = openDatabase(':memory:');
    await migrate(early, MIGRATIONS.slice(0, 42));
    await early.run('ALTER TABLE subscriptions RENAME TO recurring_payments');
    // a saving made before it had created_at: 0
    await early.run('ALTER TABLE sub_savings DROP COLUMN created_at');
    await early.run("INSERT INTO sub_savings (id, sub_id, since_ym, start_minor) VALUES (4, 1, '2026-10', 0)");
    await migrate(early);
    expect(
      await early.get(
        "SELECT count(*) AS n FROM sqlite_master WHERE name IN ('recurring_payments', 'payment_savings', 'payment_contributions')",
      ),
    ).toEqual({ n: 3 });
    expect(await early.get('SELECT id, created_at FROM payment_savings')).toEqual({ id: 4, created_at: 0 });
  });

  test('migration 44: an obligatory payment of this month on is a repeating one — the day after its last spending, counted from it', async () => {
    jest.useFakeTimers({ now: new Date('2026-10-15T12:00:00'), advanceTimers: true });
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 43));
    await db.run("INSERT INTO categories (id, name, emoji) VALUES (90, 'Квартира', '🏠'), (91, 'Спорт', '🏋️')");
    await db.run("INSERT INTO plan_months (ym) VALUES ('2026-09'), ('2026-10'), ('2026-11')");
    // "Квартира" in November too: still one payment
    await db.run(`INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES
      ('2026-09', 90, 60000, 'fixed', 'USD'), ('2026-10', 90, 60000, 'fixed', 'USD'), ('2026-10', 91, 30000, 'fixed', 'GEL'),
      ('2026-11', 90, 60000, 'fixed', 'USD')`);
    // rent paid by a transfer on 1 October; no spending in "Спорт"
    await db.run(
      `INSERT INTO transactions (bank, kind, amount_minor, currency, merchant_key, category_id, category_source, occurred_at, raw_sms, sms_hash)
      VALUES ('tbc', 'transfer', 60000, 'USD', 'LANDLORD', 90, 'user', ?, '', 'r1')`,
      [Math.floor(new Date('2026-10-01T10:00:00').getTime() / 1000)],
    );
    await migrate(db, MIGRATIONS.slice(0, 44));
    jest.useRealTimers();
    expect(
      await db.all(
        'SELECT category_id, merchant_key, amount_minor, currency, period_months, due FROM recurring_payments ORDER BY category_id',
      ),
    ).toEqual([
      {
        category_id: 90,
        merchant_key: null,
        amount_minor: 60000,
        currency: 'USD',
        period_months: 1,
        due: '2026-11-01',
      },
      { category_id: 91, merchant_key: null, amount_minor: 30000, currency: 'GEL', period_months: 1, due: null },
    ]);
    expect(await db.all('SELECT id, recurring FROM categories WHERE id IN (90, 91)')).toEqual([
      { id: 90, recurring: 1 },
      { id: 91, recurring: 1 },
    ]);
    // with a day — counted ('subs'); without — by hand; September stays as it was
    expect(await db.all('SELECT ym, category_id, kind FROM plan_items ORDER BY ym, category_id')).toEqual([
      { ym: '2026-09', category_id: 90, kind: 'fixed' },
      { ym: '2026-10', category_id: 90, kind: 'subs' },
      { ym: '2026-10', category_id: 91, kind: 'fixed' },
      { ym: '2026-11', category_id: 90, kind: 'subs' },
    ]);
  });

  test("migration 45: 44 undone — the payments without a merchant go, their categories obligatory again; a merchant's payment stays", async () => {
    jest.useFakeTimers({ now: new Date('2026-10-15T12:00:00'), advanceTimers: true });
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 44));
    // as 44 left them: "Квартира" with a payment without a merchant (counted, saving), "Подписки" with Netflix's and one by hand
    await db.run(
      "INSERT INTO categories (id, name, emoji, recurring) VALUES (90, 'Квартира', '🏠', 1), (92, 'Подписки', '📺', 1)",
    );
    await db.run("INSERT INTO plan_months (ym) VALUES ('2026-09'), ('2026-10'), ('2026-11')");
    await db.run(`INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES
      ('2026-09', 90, 60000, 'subs', 'USD'), ('2026-10', 90, 60000, 'subs', 'USD'), ('2026-11', 90, 60000, 'subs', 'USD'), ('2026-10', 92, 4000, 'subs', 'GEL')`);
    await db.run(`INSERT INTO recurring_payments (id, category_id, merchant_key, name, amount_minor, currency, period_months, due, since_ym, created_at) VALUES
      (1, 90, NULL, 'Квартира', 60000, 'USD', 1, '2026-11-01', '2026-10', 0), (2, 92, 'NETFLIX', 'Netflix', 3000, 'GEL', 1, '2026-10-20', '2026-10', 0),
      (3, 92, NULL, 'Подписки', 1000, 'GEL', 1, NULL, '2026-10', 0)`);
    await db.run("INSERT INTO payment_savings (id, payment_id, since_ym) VALUES (7, 1, '2026-10')");
    await db.run("INSERT INTO payment_contributions (saving_id, ym, minor) VALUES (7, '2026-10', 100)");
    await migrate(db);
    jest.useRealTimers();
    expect(await db.all('SELECT id FROM recurring_payments')).toEqual([{ id: 2 }]);
    expect(await db.get('SELECT count(*) AS n FROM payment_savings')).toEqual({ n: 0 });
    expect(await db.get('SELECT count(*) AS n FROM payment_contributions')).toEqual({ n: 0 });
    expect(await db.all('SELECT id, recurring FROM categories WHERE id IN (90, 92) ORDER BY id')).toEqual([
      { id: 90, recurring: 0 },
      { id: 92, recurring: 1 },
    ]);
    // this month on obligatory again, the amount as it was; September stays; "Подписки" still counted from Netflix
    expect(await db.all('SELECT ym, category_id, kind, limit_minor FROM plan_items ORDER BY ym, category_id')).toEqual([
      { ym: '2026-09', category_id: 90, kind: 'subs', limit_minor: 60000 },
      { ym: '2026-10', category_id: 90, kind: 'fixed', limit_minor: 60000 },
      { ym: '2026-10', category_id: 92, kind: 'subs', limit_minor: 4000 },
      { ym: '2026-11', category_id: 90, kind: 'fixed', limit_minor: 60000 },
    ]);
  });

  test('migration 46: the payments there are — in months; weeks and once allowed, nothing else', async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 45));
    await db.run("INSERT INTO categories (id, name, recurring) VALUES (92, 'Подписки', 1)");
    await db.run(`INSERT INTO recurring_payments (id, category_id, merchant_key, name, amount_minor, currency, period_months, due, since_ym, created_at)
      VALUES (1, 92, 'NETFLIX', 'Netflix', 3000, 'GEL', 12, '2026-10-20', '2026-10', 0)`);
    await migrate(db);
    expect(await db.get('SELECT period_months, period_unit FROM recurring_payments')).toEqual({
      period_months: 12,
      period_unit: 'month',
    });
    await db.run("UPDATE recurring_payments SET period_unit = 'week', period_months = 1");
    await db.run("UPDATE recurring_payments SET period_unit = 'once'");
    await expect(db.run("UPDATE recurring_payments SET period_unit = 'day'")).rejects.toHaveProperty(
      'message',
      expect.stringContaining('CHECK constraint failed'),
    );
  });

  test('migration 47: repeating payments on with none left — off, this month on a one-off payment; "Подписки" stays on', async () => {
    jest.useFakeTimers({ now: new Date('2026-10-18T12:00:00'), advanceTimers: true });
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 46));
    await db.run(
      "INSERT INTO categories (id, name, recurring) VALUES (90, 'Аренда', 1), (91, 'Спорт', 1), (92, 'Подписки', 1)",
    );
    // Аренда: only a deleted one; Спорт: a live one
    await db.run(`INSERT INTO recurring_payments (id, category_id, merchant_key, name, amount_minor, currency, period_months, due, since_ym, created_at, deleted_at)
      VALUES (1, 90, NULL, 'Аренда', 130000, 'GEL', 1, '2026-10-13', '2026-10', 0, 5), (2, 91, NULL, 'Спорт', 9000, 'GEL', 1, '2026-10-20', '2026-10', 0, NULL)`);
    await db.run(
      "INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES ('2026-09', 90, 130000, 'subs', 'GEL'), ('2026-10', 90, 130000, 'subs', 'GEL')",
    );
    await migrate(db, MIGRATIONS.slice(0, 47));
    jest.useRealTimers();
    expect(await db.all('SELECT id, recurring FROM categories WHERE id IN (90, 91, 92) ORDER BY id')).toEqual([
      { id: 90, recurring: 0 },
      { id: 91, recurring: 1 },
      { id: 92, recurring: 1 },
    ]);
    expect(await db.all('SELECT ym, kind, limit_minor FROM plan_items WHERE category_id = 90 ORDER BY ym')).toEqual([
      { ym: '2026-09', kind: 'subs', limit_minor: 130000 },
      { ym: '2026-10', kind: 'fixed', limit_minor: 130000 },
    ]);
  });

  test('migration 48: payments are made of operations only — those without a merchant go with their savings; a category left without any is off', async () => {
    jest.useFakeTimers({ now: new Date('2026-10-20T12:00:00'), advanceTimers: true });
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 47));
    // Аренда: one by hand only; Спорт: one by hand and a merchant's; "Подписки": one by hand only
    await db.run(
      "INSERT INTO categories (id, name, recurring) VALUES (90, 'Аренда', 1), (91, 'Спорт', 1), (92, 'Подписки', 1)",
    );
    await db.run(`INSERT INTO recurring_payments (id, category_id, merchant_key, name, amount_minor, currency, period_months, due, since_ym, created_at) VALUES
      (1, 90, NULL, 'Аренда', 130000, 'GEL', 1, '2026-11-05', '2026-10', 0), (2, 91, NULL, 'Спорт', 9000, 'GEL', 1, NULL, '2026-10', 0),
      (3, 91, 'FITPASS', 'Fitpass', 5000, 'GEL', 1, '2026-10-25', '2026-10', 0), (4, 92, NULL, 'Подписки', 1000, 'GEL', 1, NULL, '2026-10', 0)`);
    await db.run("INSERT INTO payment_savings (id, payment_id, since_ym) VALUES (7, 1, '2026-10')");
    await db.run("INSERT INTO payment_contributions (saving_id, ym, minor) VALUES (7, '2026-10', 100)");
    await db.run(
      "INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES ('2026-09', 90, 130000, 'subs', 'GEL'), ('2026-10', 90, 130000, 'subs', 'GEL')",
    );
    await migrate(db);
    jest.useRealTimers();
    expect(await db.all('SELECT id FROM recurring_payments')).toEqual([{ id: 3 }]);
    expect(await db.get('SELECT count(*) AS n FROM payment_savings')).toEqual({ n: 0 });
    expect(await db.get('SELECT count(*) AS n FROM payment_contributions')).toEqual({ n: 0 });
    expect(await db.all('SELECT id, recurring FROM categories WHERE id IN (90, 91, 92) ORDER BY id')).toEqual([
      { id: 90, recurring: 0 },
      { id: 91, recurring: 1 },
      { id: 92, recurring: 1 },
    ]);
    // this month on a one-off payment, the amount as it was; September stays
    expect(await db.all('SELECT ym, kind, limit_minor FROM plan_items WHERE category_id = 90 ORDER BY ym')).toEqual([
      { ym: '2026-09', kind: 'subs', limit_minor: 130000 },
      { ym: '2026-10', kind: 'fixed', limit_minor: 130000 },
    ]);
  });

  test("migration 49: a one-off payment repeated each month — a regular payment of the category's spending, monthly, no day; the pin goes", async () => {
    jest.useFakeTimers({ now: new Date('2026-10-20T12:00:00'), advanceTimers: true });
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 48));
    await db.run("INSERT INTO categories (id, name) VALUES (90, 'Подарки'), (91, 'Еда'), (92, 'Аренда')");
    await db.run("INSERT INTO plan_months (ym) VALUES ('2026-09'), ('2026-10'), ('2026-11')");
    // "Подарки" in November too — still one payment; "Аренда" has its payment already — no other
    await db.run(`INSERT INTO plan_items (ym, category_id, limit_minor, pinned, kind, currency) VALUES
      ('2026-09', 90, 5000, 1, 'fixed', 'GEL'), ('2026-10', 90, 5000, 1, 'fixed', 'GEL'), ('2026-10', 91, 60000, 1, 'limit', 'GEL'),
      ('2026-11', 90, 5000, 1, 'fixed', 'GEL'), ('2026-10', 92, 90000, 1, 'fixed', 'GEL')`);
    await db.run(
      "INSERT INTO recurring_payments (category_id, merchant_key, name, amount_minor, currency, since_ym, created_at) VALUES (92, 'LANDLORD', 'Аренда', 90000, 'GEL', '2026-10', 0)",
    );
    await migrate(db);
    jest.useRealTimers();
    expect(await db.all('SELECT ym, category_id, pinned FROM plan_items ORDER BY ym, category_id')).toEqual([
      { ym: '2026-09', category_id: 90, pinned: 1 },
      { ym: '2026-10', category_id: 90, pinned: 0 },
      { ym: '2026-10', category_id: 91, pinned: 1 },
      { ym: '2026-10', category_id: 92, pinned: 0 },
      { ym: '2026-11', category_id: 90, pinned: 0 },
    ]);
    // "Подарки": the same amount each month as its own payment ("Траты категории"), without a day
    expect(
      await db.all(
        'SELECT category_id, merchant_key, name, amount_minor, period_months, due FROM recurring_payments ORDER BY category_id',
      ),
    ).toEqual([
      { category_id: 90, merchant_key: null, name: 'Подарки', amount_minor: 5000, period_months: 1, due: null },
      { category_id: 92, merchant_key: 'LANDLORD', name: 'Аренда', amount_minor: 90000, period_months: 1, due: null },
    ]);
    expect(await db.all('SELECT id, recurring, by_merchant FROM categories WHERE id IN (90, 91) ORDER BY id')).toEqual([
      { id: 90, recurring: 1, by_merchant: 0 },
      { id: 91, recurring: 0, by_merchant: 0 },
    ]);
  });

  test("migration 53: a payment stored in the budget's dollars that is whole lari by the plan's rate — in lari again; typed in dollars — stays", async () => {
    jest.useFakeTimers({ now: new Date('2026-10-20T12:00:00'), advanceTimers: true });
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 52));
    await db.run(
      "INSERT INTO categories (id, name) VALUES (90, 'Спорт'), (91, 'Подписки'), (92, 'Отпуск'), (93, 'Еда')",
    );
    await db.run("INSERT INTO plan_months (ym, budget_currency) VALUES ('2026-09', 'USD'), ('2026-10', 'USD')");
    await db.run("INSERT INTO fx_rates (date, currency, gel_per_unit) VALUES ('2026-10-01', 'USD', 2.6)");
    // 288.46 $ × 2.6 = 749.996 ₾ — whole; 70.73 $ = 183.898 ₾ — not (a regular category's: counted again by its payments);
    // 100 $ typed; a limit's own; September — past
    await db.run(`INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES
      ('2026-10', 90, 28846, 'fixed', 'USD'), ('2026-10', 91, 7073, 'subs', 'USD'), ('2026-10', 92, 10000, 'fixed', 'USD'),
      ('2026-10', 93, 28846, 'limit', 'USD'), ('2026-09', 90, 28846, 'fixed', 'USD')`);
    await migrate(db);
    jest.useRealTimers();
    expect(
      await db.all('SELECT ym, category_id, limit_minor, currency FROM plan_items ORDER BY ym, category_id'),
    ).toEqual([
      { ym: '2026-09', category_id: 90, limit_minor: 28846, currency: 'USD' },
      { ym: '2026-10', category_id: 90, limit_minor: 75000, currency: 'GEL' },
      { ym: '2026-10', category_id: 91, limit_minor: 7073, currency: 'USD' },
      { ym: '2026-10', category_id: 92, limit_minor: 10000, currency: 'USD' },
      { ym: '2026-10', category_id: 93, limit_minor: 28846, currency: 'USD' },
    ]);
  });

  test('migration 54: "Это оплата?" answers gone with their table (a category\'s own payment isn\'t matched with operations)', async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 53));
    expect(await db.get("SELECT 1 AS n FROM sqlite_master WHERE name = 'payment_answers'")).toEqual({ n: 1 });
    await migrate(db);
    expect(await db.get("SELECT 1 AS n FROM sqlite_master WHERE name = 'payment_answers'")).toBeFalsy();
  });

  test('migration 55: a regular payment within the month saved not repeated ends with its month; one with an earlier end keeps it', async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 54));
    await db.run("INSERT INTO categories (id, name) VALUES (90, 'Обеды'), (91, 'Йога'), (92, 'Психолог'), (93, 'Еда')");
    await db.run(`INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency, pinned, every, weekdays, unit_minor, until) VALUES
      ('2026-10', 90, 15500, 'fixed', 'GEL', 0, 'day', NULL, 500, NULL), ('2026-10', 91, 6000, 'fixed', 'GEL', 0, 'week', 1, 3000, '2026-10-15'),
      ('2026-10', 92, 60000, 'fixed', 'GEL', 1, 'week', 2, 15000, NULL), ('2026-10', 93, 40000, 'limit', 'GEL', 0, NULL, NULL, NULL, NULL)`);
    await migrate(db);
    expect(await db.all('SELECT category_id, pinned, until FROM plan_items ORDER BY category_id')).toEqual([
      { category_id: 90, pinned: 1, until: '2026-10-31' },
      { category_id: 91, pinned: 1, until: '2026-10-15' },
      { category_id: 92, pinned: 1, until: null },
      { category_id: 93, pinned: 0, until: null },
    ]);
  });

  test("migration 56: the current and coming months' items without an amount (not funds) — in the app's currency", async () => {
    jest.useFakeTimers({ now: new Date('2026-10-20T12:00:00'), advanceTimers: true });
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 55));
    await db.run("INSERT INTO categories (id, name) VALUES (90, 'Еда'), (91, 'Кафе'), (92, 'Отпуск')");
    await db.run(`INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES
      ('2026-10', 90, 0, 'limit', 'USD'), ('2026-10', 91, 5000, 'limit', 'USD'), ('2026-10', 92, 0, 'fund', 'USD'), ('2026-09', 90, 0, 'limit', 'USD')`);
    await migrate(db);
    jest.useRealTimers();
    expect(await db.all('SELECT ym, category_id, currency FROM plan_items ORDER BY ym, category_id')).toEqual([
      { ym: '2026-09', category_id: 90, currency: 'USD' },
      { ym: '2026-10', category_id: 90, currency: 'GEL' },
      { ym: '2026-10', category_id: 91, currency: 'USD' },
      { ym: '2026-10', category_id: 92, currency: 'USD' },
    ]);
  });

  test('migration 59: seconds left on a merchant ("Wolt :17", "Wolt: 25") join into one shop', async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 58));
    const sms = (sec: string) => `12.00GEL\n(*1234)\nWolt 05/02/26 14:08:${sec}\nBalance: 10.00GEL`;
    const add = (name: string, key: string, body: string, hash: string) =>
      db.run(
        `INSERT INTO transactions (bank, kind, amount_minor, currency, raw_merchant, merchant_key, occurred_at, raw_sms, sms_hash)
        VALUES ('tbc', 'purchase', 100, 'GEL', ?, ?, 1, ?, ?)`,
        [name, key, body, hash],
      );
    await add('Wolt :17', 'WOLT :17', sms('17'), 'a');
    await add('Wolt :25', 'WOLT :25', sms('25'), 'b');
    await add('Wolt: 36', 'WOLT: 36', 'not an sms', 'c');
    await add('SPAR', 'SPAR', '4.00GEL\n(*1234)\nSPAR\nBalance: 1GEL\n05/02/26 12:00', 'd');
    await db.run(
      "INSERT INTO merchant_rules (match_type, pattern, category_id, created_at) VALUES ('exact', 'WOLT :17', 1, 0)",
    );
    await migrate(db);
    expect(await db.all('SELECT raw_merchant AS m, merchant_key AS k FROM transactions ORDER BY sms_hash')).toEqual([
      { m: 'Wolt', k: 'WOLT' },
      { m: 'Wolt', k: 'WOLT' },
      { m: 'Wolt', k: 'WOLT' },
      { m: 'SPAR', k: 'SPAR' },
    ]);
    expect(await db.all('SELECT pattern FROM merchant_rules')).toEqual([{ pattern: 'WOLT' }]);
  });
  test('migration 62: a 🔒 that is all that is free within 1% (the rate moved it) is "MAX" again; less, or a past month — kept', async () => {
    jest.useFakeTimers({ now: new Date('2026-10-30T12:00:00'), advanceTimers: true });
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 61));
    await db.run("INSERT INTO fx_rates (date, currency, gel_per_unit) VALUES ('2026-10-01', 'USD', 2.6)");
    await db.run("INSERT INTO categories (id, name) VALUES (90, 'Еда'), (91, 'Ортогнатия')");
    // 4 000 $, 5% outside the plan, 6 850.40 ₾ planned, 385 $ to a fund: 780.23 $ free, 775.50 $ locked
    await db.run(`INSERT INTO plan_months (ym, budget_minor, budget_currency, unplanned_pct, locked_minor) VALUES
      ('2026-09', 400000, 'USD', 5, 77550), ('2026-10', 400000, 'USD', 5, 77550), ('2026-11', 400000, 'USD', 5, 30000)`);
    for (const ym of ['2026-09', '2026-10', '2026-11']) {
      await db.run(
        `INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES
        (?, 90, 685040, 'limit', 'GEL'), (?, 91, 38500, 'fund', 'USD')`,
        [ym, ym],
      );
    }
    await migrate(db, MIGRATIONS.slice(0, 62));
    jest.useRealTimers();
    expect(await db.all('SELECT ym, locked_minor AS l, locked_is_max AS m FROM plan_months ORDER BY ym')).toEqual([
      { ym: '2026-09', l: 77550, m: 0 },
      { ym: '2026-10', l: 0, m: 1 },
      { ym: '2026-11', l: 30000, m: 0 },
    ]);
  });
  test('migration 63: a month made before it began gets the budget of the month before (none, or the currency); its own amount, a past one — kept', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-01T10:00:00'), advanceTimers: true });
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 62));
    // November made in October before its budget went to dollars; December without a budget; January its own
    await db.run(`INSERT INTO plan_months (ym, budget_minor, budget_currency) VALUES
      ('2026-09', 500000, 'GEL'), ('2026-10', 500000, 'USD'), ('2026-11', 500000, 'GEL'), ('2026-12', NULL, 'GEL'), ('2027-01', 700000, 'GEL')`);
    await migrate(db);
    jest.useRealTimers();
    expect(
      await db.all('SELECT ym, budget_minor AS b, budget_currency AS c, follows FROM plan_months ORDER BY ym'),
    ).toEqual([
      { ym: '2026-09', b: 500000, c: 'GEL', follows: 0 },
      { ym: '2026-10', b: 500000, c: 'USD', follows: 0 },
      { ym: '2026-11', b: 500000, c: 'USD', follows: 0 },
      { ym: '2026-12', b: 500000, c: 'USD', follows: 0 },
      { ym: '2027-01', b: 700000, c: 'GEL', follows: 0 },
    ]);
  });
  test('migration 72: a "MAX" month keeps the amount it has; the first % — from the last month (to 5% stops); the current and coming months take it', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-10T12:00:00'), advanceTimers: true });
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 71));
    await db.run("INSERT INTO categories (id, name) VALUES (90, 'Еда')");
    // October: MAX of 5 000 ₾, 10% outside the plan, 3 000 planned — 1 500; November: 740 of 5 000 (14.8%)
    await db.run(`INSERT INTO plan_months (ym, budget_minor, budget_currency, unplanned_pct, locked_minor, locked_is_max) VALUES
      ('2026-10', 500000, 'GEL', 10, 0, 1), ('2026-11', 500000, 'GEL', 10, 74000, 0), ('2026-12', 500000, 'GEL', 10, 74000, 0)`);
    await db.run(
      "INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES ('2026-10', 90, 300000, 'limit', 'GEL')",
    );
    await migrate(db);
    jest.useRealTimers();
    expect(
      await db.all('SELECT ym, locked_minor AS l, locked_is_max AS m, locked_pct AS p FROM plan_months ORDER BY ym'),
    ).toEqual([
      { ym: '2026-10', l: 150000, m: 0, p: null },
      { ym: '2026-11', l: 74000, m: 0, p: 15 },
      { ym: '2026-12', l: 74000, m: 0, p: 15 },
    ]);
    expect(await db.get("SELECT value FROM app_settings WHERE key = 'locked_pct'")).toEqual({ value: '15' });
  });
  test('migration 72: nothing locked in the last month — the % not set', async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 71));
    await db.run(
      "INSERT INTO plan_months (ym, budget_minor, budget_currency, locked_minor) VALUES ('2026-10', 500000, 'GEL', 0)",
    );
    await migrate(db);
    expect(await db.get("SELECT value FROM app_settings WHERE key = 'locked_pct'")).toBeUndefined();
  });
  test('migration 74: a month whose 🔒 and what was taken are past its % — within it (0% — nothing); a closed one, one within — kept', async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 73));
    // 2026-12: 0% typed after the plan took 621.16 $, 356.05 of it given back; 2026-11: 10% with 300 taken, closed;
    // 2027-01: 20% — 800, 500 locked and 200 taken (100 less — the plan left no more): as it is
    await db.run(`INSERT INTO plan_months (ym, budget_minor, budget_currency, locked_pct, locked_minor, locked_taken_minor) VALUES
      ('2026-11', 400000, 'USD', 10, 35605, 30000), ('2026-12', 400000, 'USD', 0, 35605, 26511),
      ('2027-01', 400000, 'USD', 20, 50000, 20000)`);
    await db.run("INSERT INTO month_closes (ym, closed_at) VALUES ('2026-11', 1)");
    await migrate(db);
    expect(await db.all('SELECT ym, locked_minor AS l, locked_taken_minor AS t FROM plan_months ORDER BY ym')).toEqual([
      { ym: '2026-11', l: 35605, t: 30000 },
      { ym: '2026-12', l: 0, t: 0 },
      { ym: '2027-01', l: 50000, t: 20000 },
    ]);
  });
  test("migration 77: a category's own payment rarer than monthly — a fund that repeats, with what its saving started with; monthly ones, merchants' and a category once a fund — kept", async () => {
    jest.useFakeTimers({ now: new Date('2026-10-15T12:00:00'), advanceTimers: true });
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 76));
    await db.run(`INSERT INTO categories (id, name, plan_kind, recurring, impulse) VALUES
      (90, 'Страховка', 'regular', 1, 1), (91, 'Аренда', 'regular', 1, 0), (92, 'Подписки', NULL, 1, 0), (93, 'Отпуск', 'regular', 1, 0), (94, 'Техосмотр', 'regular', 1, 0)`);
    await db.run(`INSERT INTO recurring_payments (id, category_id, merchant_key, name, amount_minor, currency, period_months, due, since_ym, created_at) VALUES
      (1, 90, NULL, 'Страховка', 120000, 'GEL', 12, '2026-03-03', '2026-03', 0),
      (2, 91, NULL, 'Аренда', 80000, 'GEL', 1, NULL, '2026-03', 0),
      (3, 92, 'ICLOUD', 'iCloud', 3000, 'GEL', 12, '2026-05-01', '2026-03', 0),
      (4, 93, NULL, 'Отпуск', 50000, 'GEL', 6, '2026-08-01', '2026-03', 0),
      (5, 94, NULL, 'Техосмотр', 9000, 'GEL', 3, '2026-11-20', '2026-03', 0),
      (6, 94, 'GARAGE', 'Garage', 2000, 'GEL', 1, '2026-10-05', '2026-03', 0)`);
    await db.run(
      "INSERT INTO payment_savings (id, payment_id, since_ym, start_minor, created_at) VALUES (7, 1, '2026-03', 20000, 0)",
    );
    await db.run("INSERT INTO payment_contributions (saving_id, ym, minor) VALUES (7, '2026-09', 10000)");
    await db.run(`INSERT INTO funds (category_id, target_minor, currency, due, start_minor, since_ym, closed_ym, released_minor)
      VALUES (93, 100000, 'GEL', '2026-05-01', 0, '2026-01', '2026-04', 30000)`);
    await db.run(`INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES
      ('2026-09', 90, 0, 'subs', 'GEL'), ('2026-10', 90, 0, 'subs', 'GEL')`);
    await migrate(db);
    jest.useRealTimers();
    expect(
      await db.all('SELECT category_id, target_minor, due, start_minor, since_ym, period FROM funds ORDER BY 1'),
    ).toEqual([
      { category_id: 90, target_minor: 120000, due: '2026-03-03', start_minor: 20000, since_ym: '2026-10', period: 12 },
      { category_id: 93, target_minor: 100000, due: '2026-05-01', start_minor: 0, since_ym: '2026-01', period: null },
      // nothing saved for it: none to start with
      { category_id: 94, target_minor: 9000, due: '2026-11-20', start_minor: 0, since_ym: '2026-10', period: 3 },
    ]);
    expect(await db.all('SELECT id FROM recurring_payments ORDER BY id')).toEqual([
      { id: 2 },
      { id: 3 },
      { id: 4 },
      { id: 6 },
    ]);
    // its subscription stays: the repeating payments on
    expect(await db.get('SELECT plan_kind, recurring FROM categories WHERE id = 94')).toEqual({
      plan_kind: 'fund',
      recurring: 1,
    });
    expect(await db.all('SELECT id FROM payment_savings')).toEqual([]);
    expect(await db.get('SELECT plan_kind, recurring, impulse FROM categories WHERE id = 90')).toEqual({
      plan_kind: 'fund',
      recurring: 0,
      impulse: 0,
    });
    expect(await db.all('SELECT ym FROM plan_items WHERE category_id = 90')).toEqual([{ ym: '2026-09' }]);
  });
  test("migration 79: a month not closed whose 🔒 isn't the settings' — its own; closed ones, the settings' — not", async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 78));
    await db.run("INSERT INTO app_settings (key, value) VALUES ('locked_pct', '10')");
    await db.run(`INSERT INTO plan_months (ym, budget_minor, budget_currency, locked_pct, locked_minor) VALUES
      ('2026-08', 300000, 'GEL', 20, 60000), ('2026-09', 300000, 'GEL', 20, 60000), ('2026-10', 300000, 'GEL', 10, 30000),
      ('2026-11', 300000, 'GEL', NULL, 25000), ('2026-12', 300000, 'GEL', NULL, 0)`);
    await db.run("INSERT INTO month_closes (ym, closed_at) VALUES ('2026-08', 1)");
    await migrate(db);
    expect(await db.all('SELECT ym, locked_own AS o FROM plan_months ORDER BY ym')).toEqual([
      { ym: '2026-08', o: 0 },
      { ym: '2026-09', o: 1 },
      { ym: '2026-10', o: 0 },
      { ym: '2026-11', o: 1 },
      { ym: '2026-12', o: 0 },
    ]);
  });
  test('migration 79: the settings an amount — a month with a % is its own', async () => {
    const db = openDatabase(':memory:');
    await migrate(db, MIGRATIONS.slice(0, 78));
    await db.run("INSERT INTO app_settings (key, value) VALUES ('locked_amount', '25000:GEL')");
    await db.run(`INSERT INTO plan_months (ym, budget_minor, budget_currency, locked_pct, locked_minor) VALUES
      ('2026-09', 300000, 'GEL', 20, 60000), ('2026-10', 300000, 'GEL', NULL, 25000)`);
    await migrate(db);
    expect(await db.all('SELECT ym, locked_own AS o FROM plan_months ORDER BY ym')).toEqual([
      { ym: '2026-09', o: 1 },
      { ym: '2026-10', o: 0 },
    ]);
  });
});

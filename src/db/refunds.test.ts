jest.mock('@/shared/navigation/navigation', () => ({ navigateWhenReady: jest.fn() }));

import { getDb } from '@/db';
import { monthStats } from '@/db/plans';
import { freshDb } from '@tests/helpers';

const DAY = 86400;
const NOW = Math.floor(new Date(2026, 9, 3, 12).getTime() / 1000);
let seq = 0;

async function add(
  kind: string,
  amount: number,
  merchantKey: string | null,
  occurredAt: number,
  categoryId: number | null = null,
) {
  const db = await getDb();
  const { lastInsertRowid } = await db.run(
    `INSERT INTO transactions (bank, kind, amount_minor, currency, raw_merchant, merchant_key, category_id, category_source, occurred_at, raw_sms, sms_hash)
      VALUES ('tbc', ?, ?, 'GEL', ?, ?, ?, ?, ?, '', ?)`,
    [kind, amount, merchantKey, merchantKey, categoryId, categoryId ? 'user' : null, occurredAt, `h${seq++}`],
  );
  return lastInsertRowid;
}

beforeEach(() => freshDb());

test('a refund without a category is subtracted from the total as "Возвраты без категории", not from a category', async () => {
  const now = new Date();
  const at = Math.floor(now.getTime() / 1000);
  await add('purchase', 12000, 'TEMU COM', at, 1);
  await add('refund', 9478, 'TEMU COM', at);
  const s = await monthStats(now.getFullYear(), now.getMonth());
  expect(s.refunds_unassigned_minor).toBe(9478);
  expect(s.spent_minor).toBe(12000 - 9478);
  expect(s.categories.map((c) => [c.category_id, c.spent_minor])).toEqual([[1, 12000]]);
});

test('a refund with a category is subtracted from it; settled on its purchase it no longer counts', async () => {
  const now = new Date();
  const at = Math.floor(now.getTime() / 1000);
  const purchase = await add('purchase', 12000, 'TEMU COM', at - 60, 1);
  const refund = await add('refund', 2000, 'TEMU COM', at, 1);
  let s = await monthStats(now.getFullYear(), now.getMonth());
  expect(s.categories.map((c) => [c.category_id, c.spent_minor])).toEqual([[1, 10000]]);
  // settled earlier on its purchase (the purchase was reduced): the refund doesn't count twice
  const db = await getDb();
  await db.run('UPDATE transactions SET amount_minor = amount_minor - 2000 WHERE id = ?', [purchase]);
  await db.run('UPDATE transactions SET refund_settled_at = 1, refund_target_id = ? WHERE id = ?', [purchase, refund]);
  s = await monthStats(now.getFullYear(), now.getMonth());
  expect(s.categories.map((c) => [c.category_id, c.spent_minor])).toEqual([[1, 10000]]);
  expect(s.refunds_unassigned_minor).toBe(0);
});

test("period stats and per-transaction spending: expenses count, deposits don't, refunds subtract", async () => {
  const { periodStats, spendingEntries } = require('@/db/plans');
  await add('purchase', 1000, 'SPAR', NOW, 1);
  await add('purchase', 500, 'WOLT', NOW, 2);
  await add('deposit', 9999, 'ANNA', NOW);
  await add('refund', 300, 'SPAR', NOW); // no category: from the total
  await add('purchase', 700, 'SPAR', NOW - 2 * DAY, 1); // another day
  const s = await periodStats(NOW - 3600, NOW + 3600);
  expect(s.spent_minor).toBe(1200);
  expect(s.refunds_unassigned_minor).toBe(300);
  expect(s.categories.map((c: { category_id: number }) => c.category_id)).toEqual([1, 2]);
  const e = await spendingEntries(NOW - 3 * DAY, NOW + DAY);
  expect(e.map((x: { spent_minor: number }) => x.spent_minor).sort((a: number, b: number) => a - b)).toEqual([
    -300, 500, 700, 1000,
  ]);
});

test("refundCategory: the merchant's category, else its latest purchase's, else none", async () => {
  const { refundCategory } = require('@/db/refunds');
  const db = await getDb();
  await db.run(
    "INSERT INTO merchant_rules (match_type, pattern, category_id, created_at) VALUES ('exact', 'WOLT', 5, 0)",
  );
  expect(await refundCategory('WOLT', NOW)).toBe(5);
  await add('purchase', 100, 'TEMU COM', NOW - 10 * DAY, 3);
  await add('purchase', 100, 'TEMU COM', NOW - 3 * DAY, 4);
  expect(await refundCategory('TEMU COM', NOW)).toBe(4);
  expect(await refundCategory('UNKNOWN', NOW)).toBeNull();
  expect(await refundCategory(null, NOW)).toBeNull();
});

test("autoCategorizeRefunds: old refunds get their merchant's category; settled or user-cleared ones are left", async () => {
  const { autoCategorizeRefunds } = require('@/db/refunds');
  await add('purchase', 1000, 'TEMU COM', NOW - DAY, 4);
  const open = await add('refund', 300, 'TEMU COM', NOW);
  const settled = await add('refund', 200, 'TEMU COM', NOW);
  const db = await getDb();
  await db.run('UPDATE transactions SET refund_settled_at = 1 WHERE id = ?', [settled]);
  const cleared = await add('refund', 100, 'TEMU COM', NOW);
  await db.run("UPDATE transactions SET category_source = 'user' WHERE id = ?", [cleared]);
  expect(await autoCategorizeRefunds()).toBe(1);
  const cat = async (id: number) =>
    (await db.get<{ category_id: number | null }>('SELECT category_id FROM transactions WHERE id = ?', [id]))!
      .category_id;
  expect([await cat(open), await cat(settled), await cat(cleared)]).toEqual([4, null, null]);
});

test('autoCategorizeRefunds takes what refundCategory would: the rule (the longest prefix), not for a mixed merchant, else the latest purchase in 90 days', async () => {
  const { autoCategorizeRefunds, refundCategory } = require('@/db/refunds');
  const { createRule } = require('@/categorize/rules');
  const db = await getDb();
  await createRule('prefix', 'BOLT', 2);
  await createRule('prefix', 'BOLT FOOD', 3);
  await createRule('exact', 'MIXED SHOP', 5);
  await db.run("INSERT INTO mixed_merchants (merchant_key, created_at) VALUES ('MIXED SHOP', 1)");
  await add('purchase', 1000, 'MIXED SHOP', NOW - 2 * DAY, 6);
  await add('purchase', 1000, 'MIXED SHOP', NOW - DAY, 7);
  await add('purchase', 1000, 'OLD SHOP', NOW - 100 * DAY, 8);
  const refunds = [
    await add('refund', 100, 'BOLT FOOD 12', NOW),
    await add('refund', 100, 'BOLT TAXI', NOW),
    await add('refund', 100, 'MIXED SHOP', NOW),
    await add('refund', 100, 'OLD SHOP', NOW),
  ];
  const expected = [];
  for (const id of refunds) {
    const r = (await db.get<{ merchant_key: string; occurred_at: number }>(
      'SELECT merchant_key, occurred_at FROM transactions WHERE id = ?',
      [id],
    ))!;
    expected.push(await refundCategory(r.merchant_key, r.occurred_at));
  }
  expect(expected).toEqual([3, 2, 7, null]);
  expect(await autoCategorizeRefunds()).toBe(3);
  const cats = [];
  for (const id of refunds)
    cats.push((await db.get<{ c: number | null }>('SELECT category_id AS c FROM transactions WHERE id = ?', [id]))!.c);
  expect(cats).toEqual(expected);
});

test('a refund of a merchant of different categories takes its primary category, not its latest purchase', async () => {
  const { autoCategorizeRefunds, refundCategory } = require('@/db/refunds');
  const db = await getDb();
  await db.run("INSERT INTO mixed_merchants (merchant_key, created_at) VALUES ('MIXED SHOP', 1)");
  await db.run(
    "INSERT INTO merchant_categories (merchant_key, category_id, position) VALUES ('MIXED SHOP', 4, 0), ('MIXED SHOP', 5, 1)",
  );
  await add('purchase', 1000, 'MIXED SHOP', NOW - DAY, 7);
  const id = await add('refund', 100, 'MIXED SHOP', NOW);
  expect(await refundCategory('MIXED SHOP', NOW)).toBe(4);
  expect(await autoCategorizeRefunds()).toBe(1);
  expect((await db.get<{ c: number }>('SELECT category_id AS c FROM transactions WHERE id = ?', [id]))!.c).toBe(4);
});

test("setting a merchant's category also gives it to its open refunds (settled ones and manual choices stay)", async () => {
  const { setMerchantCategory } = require('@/db/merchants');
  const open = await add('refund', 300, 'TEMU COM', NOW);
  const settled = await add('refund', 200, 'TEMU COM', NOW);
  const db = await getDb();
  await db.run('UPDATE transactions SET refund_settled_at = 1 WHERE id = ?', [settled]);
  const manual = await add('refund', 100, 'TEMU COM', NOW, 9); // the user's own choice ('user')
  await setMerchantCategory('TEMU COM', 4);
  const cat = async (id: number) =>
    (await db.get<{ category_id: number | null }>('SELECT category_id FROM transactions WHERE id = ?', [id]))!
      .category_id;
  expect([await cat(open), await cat(settled), await cat(manual)]).toEqual([4, null, 9]);
});

test('"Сменить тип": a deposit made a refund leaves the month\'s income for its merchant\'s category; split, each part is subtracted from its category', async () => {
  const { setTransactionKind } = require('@/db/transactions');
  const { monthIncome } = require('@/db/plans');
  const { splitTransaction } = require('@/db/parts');
  const { topUpCategoryId } = require('@/db/categories');
  const now = new Date();
  const at = Math.floor(now.getTime() / 1000);
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  await add('purchase', 10000, 'SHOP', at - 60, 1);
  await add('purchase', 5000, 'SPAR', at - 60, 2);
  const money = await add('deposit', 3000, 'SHOP', at, await topUpCategoryId());
  expect(await monthIncome(ym)).toBe(3000);
  await setTransactionKind(money, 'refund');
  expect(await monthIncome(ym)).toBe(0);
  // the category of its merchant's last purchase
  expect(
    (await (await getDb()).get<{ category_id: number }>('SELECT category_id FROM transactions WHERE id = ?', [money]))!
      .category_id,
  ).toBe(1);
  await splitTransaction(money, 1, [{ category_id: 2, amount_minor: 1000 }]);
  const s = await monthStats(now.getFullYear(), now.getMonth());
  expect(s.categories.map((c) => [c.category_id, c.spent_minor]).sort()).toEqual([
    [1, 8000],
    [2, 4000],
  ]);
  // back to a deposit: whole, income again
  await setTransactionKind(money, 'deposit');
  expect(await monthIncome(ym)).toBe(3000);
  expect(await (await getDb()).all('SELECT * FROM transaction_parts')).toEqual([]);
  // as the bank's deposit came: in «Пополнение счёта», no source
  expect(
    await (await getDb()).get('SELECT category_id, category_source FROM transactions WHERE id = ?', [money]),
  ).toEqual({ category_id: await topUpCategoryId(), category_source: null });
});

test('"Сменить тип": nothing to change — the same type, not money that came in, gone, or a refund settled on its purchase; a deposit moved to another category keeps it as a refund', async () => {
  const { setTransactionKind } = require('@/db/transactions');
  const db = await getDb();
  const row = (id: number) => db.get('SELECT kind, category_id, category_source FROM transactions WHERE id = ?', [id]);
  const deposit = await add('deposit', 3000, 'ANNA', NOW, 7);
  const purchase = await add('purchase', 1000, 'SHOP', NOW, 1);
  const settled = await add('refund', 500, 'SHOP', NOW, 1);
  await db.run('UPDATE transactions SET refund_settled_at = 1 WHERE id = ?', [settled]);
  const before = [await row(deposit), await row(purchase), await row(settled)];
  await setTransactionKind(deposit, 'deposit');
  await setTransactionKind(purchase, 'refund');
  await setTransactionKind(settled, 'deposit');
  await setTransactionKind(999999, 'refund');
  expect([await row(deposit), await row(purchase), await row(settled)]).toEqual(before);
  // in «👩 Маме» (a person paying back), not «Пополнение счёта»: made a refund, it stays there
  await setTransactionKind(deposit, 'refund');
  expect(await row(deposit)).toMatchObject({ kind: 'refund', category_id: 7 });
});

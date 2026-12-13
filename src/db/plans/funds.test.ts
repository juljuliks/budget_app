// "Копилки" (db/plans/funds.ts): the contribution, the months, the spending from it, a shortage, deleting.
import { freshDb } from '@tests/helpers';
import { getDb } from '@/db';
import {
  answerFund,
  contributionOf,
  deleteFund,
  dueIn,
  fundContribution,
  fundLedger,
  getFund,
  listPlan,
  monthStats,
  monthsBetween,
  planHistory,
  restoreFund,
  setFund,
  setLockedPct,
  setPlanBudget,
  storedBudget,
} from '@/db/plans';
import { createCategory } from '@/db/categories';
import { addManualTransaction } from '@/db/transactions';
import { everyMonths, ONCE } from '@/domain/period';

const at = (s: string) => Math.floor(new Date(s).getTime() / 1000);
const spend = (amount: number, categoryId: number, when: string, kind: 'purchase' | 'refund' = 'purchase') =>
  addManualTransaction({ amount_minor: amount, category_id: categoryId, occurred_at: at(when), kind, currency: 'GEL' });
const HOLIDAY = { target_minor: 300000, currency: 'GEL' as const, due: '2027-07-31', start_minor: 0 };

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date('2026-10-15T12:00:00'), advanceTimers: true });
  await freshDb();
});
afterEach(() => jest.useRealTimers());

test('the contribution: what is left over the months left with the due one, rounded up to whole units', () => {
  expect(monthsBetween('2026-10', '2027-07')).toBe(10);
  expect(monthsBetween('2027-08', '2027-07')).toBe(0);
  expect(contributionOf(HOLIDAY, '2026-10', 0)).toBe(30000);
  expect(contributionOf(HOLIDAY, '2026-11', 120000)).toBe(20000);
  expect(contributionOf(HOLIDAY, '2026-11', 0)).toBe(33400); // 3 000 / 9 = 333.33 → 334
  expect(contributionOf(HOLIDAY, '2027-08', 0)).toBe(0);
  expect(contributionOf(HOLIDAY, '2026-12', 400000)).toBe(0);
});

test('one that repeats: saves for each charge in turn — its date moves on by the period once its month is over', async () => {
  const yearly = { target_minor: 120000, due: '2026-03-03', period: everyMonths(12) };
  expect(dueIn(yearly, '2026-03')).toBe('2026-03-03');
  expect(dueIn(yearly, '2026-04')).toBe('2027-03-03');
  expect(dueIn({ due: '2026-08-31', period: everyMonths(6) }, '2027-01')).toBe('2027-02-28');
  // once (or no period given): its date stays
  expect(dueIn({ due: '2026-03-03', period: ONCE }, '2027-04')).toBe('2026-03-03');
  expect(dueIn({ due: '2026-03-03' }, '2027-04')).toBe('2026-03-03');
  // April 2026 – March 2027: 12 months for the next one
  expect(contributionOf(yearly, '2026-04', 0)).toBe(10000);
  expect(contributionOf(yearly, '2027-03', 110000)).toBe(10000);
  // its month over: the next charge's year
  expect(contributionOf(yearly, '2027-04', 0)).toBe(10000);
  const id = await createCategory('Страховка', '🛡');
  await setPlanBudget('2026-10', 500000, 'GEL');
  await setFund('2026-10', id, { ...HOLIDAY, target_minor: 120000, due: '2026-03-03', period: everyMonths(12) });
  expect(await getFund(id)).toMatchObject({ due: '2027-03-03', period: everyMonths(12) });
  // October 2026 – March 2027: 6 months
  expect((await listPlan('2026-10')).find((i) => i.category_id === id)).toMatchObject({ limit_minor: 20000 });
});

test("the form's contribution before saving: a new fund from «Уже отложено»; one made earlier from what it has; a repeating one to its next charge", async () => {
  const id = await createCategory('Отпуск', '🏖');
  // October – July: 10 months
  expect(await fundContribution('2026-10', id, { ...HOLIDAY, start_minor: 100000 })).toBe(20000);
  await setFund('2026-10', id, HOLIDAY);
  // November: from what it has at October's end, over 9 months
  const saved = (await fundLedger((await getFund(id))!, '2026-10', '2026-11')).balance;
  expect(await fundContribution('2026-11', id, HOLIDAY, '2026-11')).toBe(contributionOf(HOLIDAY, '2026-11', saved));
  // yearly from 3 March 2026: the next one in March 2027, 6 months from October
  expect(
    await fundContribution('2026-10', id, {
      ...HOLIDAY,
      target_minor: 120000,
      due: '2026-03-03',
      period: everyMonths(12),
    }),
  ).toBe(20000);
});

test('made: its plan item is the contribution, "Уже отложено" lowers it; the next month counts it again from what is saved', async () => {
  const id = await createCategory('Отпуск', '🏖');
  await setFund('2026-10', id, { ...HOLIDAY, start_minor: 102000 });
  const [item] = await listPlan('2026-10');
  expect(item).toMatchObject({ category_id: id, kind: 'fund', limit_minor: 19800 });
  // spent 420 in October: November's contribution covers it
  await spend(42000, id, '2026-10-12T18:00:00');
  const nov = (await listPlan('2026-11')).find((i) => i.category_id === id)!;
  // saved 1 020 + 198 − 420 = 798; 2 202 over 9 months = 244.67 → 245
  expect(nov).toMatchObject({ kind: 'fund', limit_minor: 24500 });
});

describe("the contribution fits the month's budget, nothing asked", () => {
  // October: budget 1 000, 0% outside the plan, 🔒 100 — 900 to plan; Еда 800 planned — 100 free
  async function month(locked = 10000) {
    const { setPlanAmount } = require('@/db/plans');
    const food = await createCategory('Еда', '🍎');
    await setPlanBudget('2026-10', 100000, 'GEL', 0, true, locked);
    await setPlanAmount('2026-10', food, 80000, 'limit');
  }
  const item = async (id: number) =>
    (await getDb()).get('SELECT limit_minor, cap_minor, taken_minor FROM plan_items WHERE ym = ? AND category_id = ?', [
      '2026-10',
      id,
    ]);
  const locked = async () =>
    (await (await getDb()).get<{ l: number }>("SELECT locked_minor AS l FROM plan_months WHERE ym = '2026-10'"))!.l;

  test("free first, then 🔒 — part of it too; refitted, 🔒 isn't taken twice; turned off — 🔒 gets it back", async () => {
    await month();
    const id = await createCategory('Отпуск', '🏖');
    // 1 500 by January: 375 a month — 100 free, 100 of 🔒 (all it has), 175 not this month
    await setFund('2026-10', id, { ...HOLIDAY, target_minor: 150000, due: '2027-01-31' });
    expect(await item(id)).toEqual({ limit_minor: 20000, cap_minor: 20000, taken_minor: 10000 });
    expect(await locked()).toBe(0);
    // the next month asks more (1 300 over 3 months), but Еда goes on with its 800 too: 100 free + 100 of 🔒
    expect((await listPlan('2026-11')).find((i) => i.category_id === id)).toMatchObject({ limit_minor: 20000 });
    // looked at again: the same, 🔒 not taken again
    await listPlan('2026-10');
    expect(await item(id)).toEqual({ limit_minor: 20000, cap_minor: 20000, taken_minor: 10000 });
    expect(await locked()).toBe(0);
    await deleteFund(id);
    expect(await locked()).toBe(10000);
  });

  test('turned off in the month it was made in: nothing of it left, the category as before it, 🔒 too; "Отменить" — the fund again', async () => {
    await month();
    const db = await getDb();
    // Еда took 50 of 🔒 for its 800 (said yes to "Вычесть из сбережений?"), "Импульсивные покупки" on
    await db.run("UPDATE plan_items SET taken_minor = 5000 WHERE ym = '2026-10' AND limit_minor = 80000");
    await db.run("UPDATE plan_months SET locked_minor = 5000 WHERE ym = '2026-10'");
    const food = (await db.get<{ id: number }>("SELECT id FROM categories WHERE name = 'Еда'"))!.id;
    await db.run("UPDATE categories SET impulse = 1, plan_kind = 'limit' WHERE id = ?", [food]);
    const state = async () => ({
      items: await db.all('SELECT * FROM plan_items ORDER BY ym, category_id'),
      months: await db.all('SELECT locked_minor FROM plan_months ORDER BY ym'),
      food: await db.get('SELECT impulse, plan_kind FROM categories WHERE id = ?', [food]),
      funds: await db.all('SELECT category_id FROM funds'),
    });
    const before = await state();
    await setFund('2026-10', food, { ...HOLIDAY, start_minor: 20000 });
    // changed: still what it had before it was made
    await setFund('2026-10', food, { ...HOLIDAY, target_minor: 200000 });
    const made = await state();
    expect(made.food).toEqual({ impulse: 0, plan_kind: 'fund' });
    const deleted = await deleteFund(food);
    expect(deleted).toMatchObject({ released: 0, dropped: { replaced: expect.any(String) } });
    expect(await state()).toEqual(before);
    await restoreFund(deleted!);
    expect(await state()).toEqual(made);
  });

  test('made in a coming month, turned off there: nothing stored of the category — only the fund goes', async () => {
    const id = await createCategory('Отпуск', '🏖');
    await (
      await getDb()
    ).run(
      "INSERT INTO funds (category_id, target_minor, currency, due, start_minor, since_ym) VALUES (?, 300000, 'GEL', '2027-07-31', 0, '2026-11')",
      [id],
    );
    const deleted = await deleteFund(id, '2026-11');
    expect(deleted).toMatchObject({ dropped: { replaced: null } });
    expect(await getFund(id)).toBeNull();
    await restoreFund(deleted!);
    expect(await getFund(id)).toMatchObject({ since_ym: '2026-11', closed_ym: null });
    // made by setFund there, the category not in that plan: no item to put back
    const car = await createCategory('Машина', '🚗');
    await setFund('2026-11', car, HOLIDAY);
    const dropped = await deleteFund(car, '2026-11');
    expect(JSON.parse(dropped!.dropped!.replaced!)).toMatchObject({ item: null });
    await restoreFund(dropped!);
    expect(await getFund(car)).toMatchObject({ closed_ym: null });
  });

  test('all of it fits: no cap; part from 🔒 — said (taken)', async () => {
    await month();
    const id = await createCategory('Отпуск', '🏖');
    // 600 by January: 150 a month — 100 free, 50 of 🔒
    await setFund('2026-10', id, { ...HOLIDAY, target_minor: 60000, due: '2027-01-31' });
    expect(await item(id)).toEqual({ limit_minor: 15000, cap_minor: null, taken_minor: 5000 });
    expect(await locked()).toBe(5000);
  });

  test('nothing free, 🔒 empty: 0 this month; no budget — all of it', async () => {
    await month(0);
    const { setPlanAmount } = require('@/db/plans');
    await setPlanAmount('2026-10', await createCategory('Дом', '🏠'), 20000, 'limit');
    const id = await createCategory('Отпуск', '🏖');
    await setFund('2026-10', id, { ...HOLIDAY, target_minor: 60000, due: '2027-01-31' });
    expect(await item(id)).toEqual({ limit_minor: 0, cap_minor: 0, taken_minor: 0 });
    await setPlanBudget('2026-10', null);
    await listPlan('2026-10');
    expect(await item(id)).toEqual({ limit_minor: 15000, cap_minor: null, taken_minor: 0 });
  });

  test('a fund\'s purchases are planned: "Импульсивные покупки" off', async () => {
    const id = await createCategory('Отпуск', '🏖');
    await (await getDb()).run('UPDATE categories SET impulse = 1 WHERE id = ?', [id]);
    await setFund('2026-10', id, HOLIDAY);
    expect(await (await getDb()).get('SELECT impulse FROM categories WHERE id = ?', [id])).toEqual({ impulse: 0 });
  });
});

test("the months: contributions in, spending out; past what is saved — a shortage, the month's", async () => {
  const id = await createCategory('Страховка', '📄');
  const db = await getDb();
  // made in August, the past months' contributions as they were planned, confirmed in their closes
  await db.run(
    "INSERT INTO funds (category_id, target_minor, currency, due, start_minor, since_ym) VALUES (?, 60000, 'GEL', '2027-03-15', 0, '2026-08')",
    [id],
  );
  for (const ym of ['2026-08', '2026-09']) {
    await db.run(
      "INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES (?, ?, 5000, 'fund', 'GEL')",
      [ym, id],
    );
    await answerFund(ym, id, 5000);
  }
  await spend(4000, id, '2026-09-20T12:00:00');
  await spend(9000, id, '2026-09-25T12:00:00');
  await spend(1000, id, '2026-09-26T12:00:00', 'refund');
  const { months, balance } = await fundLedger((await getFund(id))!, '2026-09');
  expect(months).toEqual([
    { ym: '2026-08', contribution: 5000, spent: 0, shortage: 0, start: 0, end: 5000 },
    { ym: '2026-09', contribution: 5000, spent: 12000, shortage: 3000, start: 5000, end: 1000 },
  ]);
  expect(balance).toBe(1000);
});

test('deleted: what it saved up to last month goes to this month\'s savings, its items from now on go; "Отменить" puts them back', async () => {
  const id = await createCategory('Ноутбук', '💻');
  const db = await getDb();
  await db.run(
    "INSERT INTO funds (category_id, target_minor, currency, due, start_minor, since_ym) VALUES (?, 150000, 'GEL', '2027-01-31', 10000, '2026-09')",
    [id],
  );
  await db.run("INSERT INTO plan_months (ym) VALUES ('2026-09')");
  await db.run(
    "INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES ('2026-09', ?, 35000, 'fund', 'GEL')",
    [id],
  );
  await answerFund('2026-09', id, 35000);
  await setPlanBudget('2026-10', 500000);
  await listPlan('2026-10');
  await listPlan('2026-11');
  const deleted = await deleteFund(id);
  expect(deleted).toMatchObject({ released: 45000 });
  expect(await getFund(id)).toMatchObject({ closed_ym: '2026-10', released_minor: 45000 });
  expect((await listPlan('2026-10')).map((i) => i.category_id)).not.toContain(id);
  expect(await db.all('SELECT ym FROM plan_items WHERE category_id = ? ORDER BY ym', [id])).toEqual([
    { ym: '2026-09' },
  ]);

  await restoreFund(deleted!);
  expect(await getFund(id)).toMatchObject({ closed_ym: null, released_minor: null });
  expect(
    (await db.all<{ ym: string }>('SELECT ym FROM plan_items WHERE category_id = ? ORDER BY ym', [id])).map(
      (r) => r.ym,
    ),
  ).toEqual(['2026-09', '2026-10', '2026-11']);
});

test("the month's stats: a fund's spending apart, not in the totals but its shortage; the history spends its contribution", async () => {
  const fund = await createCategory('Отпуск', '🏖');
  const food = await createCategory('Еда', '🛒');
  const db = await getDb();
  await db.run(
    "INSERT INTO funds (category_id, target_minor, currency, due, start_minor, since_ym) VALUES (?, 300000, 'GEL', '2027-07-31', 100000, '2026-09')",
    [fund],
  );
  await db.run("INSERT INTO plan_months (ym, budget_minor) VALUES ('2026-09', 500000)");
  await db.run(
    "INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES ('2026-09', ?, 20000, 'fund', 'GEL')",
    [fund],
  );
  await answerFund('2026-09', fund, 20000);
  await db.run("INSERT INTO plan_items (ym, category_id, limit_minor, currency) VALUES ('2026-09', ?, 50000, 'GEL')", [
    food,
  ]);
  await spend(30000, food, '2026-09-05T12:00:00');
  await spend(130000, fund, '2026-09-20T12:00:00');

  const stats = await monthStats(2026, 8);
  expect(stats.categories.map((c) => c.category_id)).toEqual([food]);
  expect(stats.funds).toEqual([
    expect.objectContaining({
      category_id: fund,
      spent_minor: 130000,
      available_minor: 120000,
      shortage_minor: 10000,
      left_minor: 0,
      contribution_minor: 20000,
    }),
  ]);
  // the food and what the fund lacked
  expect(stats.spent_minor).toBe(40000);
  expect(stats.planned_minor).toBe(50000);

  const sep = (await planHistory()).find((m) => m.ym === '2026-09')!;
  // food 300 + the contribution 200 + the shortage 100
  expect(sep).toMatchObject({ spent_minor: 60000, planned_minor: 70000, funds_minor: 20000 });
});

test("deleted this month: the history gives what it saved to this month's savings", async () => {
  const id = await createCategory('Ноутбук', '💻');
  const db = await getDb();
  await db.run(
    "INSERT INTO funds (category_id, target_minor, currency, due, start_minor, since_ym) VALUES (?, 150000, 'GEL', '2027-01-31', 10000, '2026-09')",
    [id],
  );
  await db.run("INSERT INTO plan_months (ym) VALUES ('2026-09')");
  await db.run(
    "INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES ('2026-09', ?, 35000, 'fund', 'GEL')",
    [id],
  );
  await answerFund('2026-09', id, 35000);
  await setPlanBudget('2026-10', 500000);
  await deleteFund(id);
  const [oct] = await planHistory();
  expect(oct).toMatchObject({ ym: '2026-10', released: [{ name: 'Ноутбук', emoji: '💻', minor: 45000 }] });
});

test("a fund is in each coming month's plan: one made after the next month was planned, by hand too", async () => {
  await setPlanBudget('2026-10', 500000);
  await setPlanBudget('2026-11', 500000);
  const id = await createCategory('Отпуск', '🏖');
  await setFund('2026-10', id, HOLIDAY);
  expect((await listPlan('2026-11')).find((i) => i.category_id === id)).toMatchObject({
    kind: 'fund',
    limit_minor: 30000,
  });
});

test("deleting from a past month removes that month's plan item and closes the fund from it", async () => {
  const id = await createCategory('Отпуск', '🏖');
  const db = await getDb();
  // fund since September (past), with plan items in Sep (past) and Oct (current)
  await db.run(
    "INSERT INTO funds (category_id, target_minor, currency, due, start_minor, since_ym) VALUES (?, 300000, 'GEL', '2027-07-31', 0, '2026-09')",
    [id],
  );
  await db.run(
    "INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES ('2026-09', ?, 30000, 'fund', 'GEL')",
    [id],
  );
  await db.run(
    "INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES ('2026-10', ?, 30000, 'fund', 'GEL')",
    [id],
  );

  await deleteFund(id, '2026-09');

  // fund is closed from September: no longer active in it
  expect((await getFund(id))?.closed_ym).toBe('2026-09');
  // both plan items gone (September and later)
  const items = await db.all<{ ym: string }>("SELECT ym FROM plan_items WHERE category_id = ? AND kind = 'fund'", [id]);
  expect(items).toEqual([]);
});

test('"Отложить сразу" by %: the funds come first — what is free, then 🔒; what they took — «копилкам не хватило свободного»', async () => {
  const db = await getDb();
  const food = await createCategory('Еда', '🍎');
  await setLockedPct(30, '2026-10');
  await setPlanBudget('2026-10', 100000, 'GEL', 0, true);
  expect((await storedBudget('2026-10'))!.locked_minor).toBe(30000);
  const { setPlanAmount } = require('@/db/plans');
  await setPlanAmount('2026-10', food, 60000, 'limit');
  const id = await createCategory('Отпуск', '🏖');
  // 1 500 by January: 375 a month — 100 free in the plan, 275 of 🔒
  await setFund('2026-10', id, { ...HOLIDAY, target_minor: 150000, due: '2027-01-31' });
  expect(
    await db.get(
      "SELECT limit_minor, cap_minor, taken_minor FROM plan_items WHERE ym = '2026-10' AND category_id = ?",
      [id],
    ),
  ).toEqual({ limit_minor: 37500, cap_minor: null, taken_minor: 27500 });
  expect(await storedBudget('2026-10')).toEqual(
    expect.objectContaining({
      locked_minor: 2500,
      locked_pct: 30,
      locked_taken_minor: 27500,
      locked_funds_minor: 27500,
    }),
  );
  // 20%: the funds fitted again — 200 free in the plan now, 175 of 🔒: what 🔒 keeps is the same
  await setLockedPct(20, '2026-10');
  expect(await storedBudget('2026-10')).toEqual(
    expect.objectContaining({ locked_minor: 2500, locked_taken_minor: 17500 }),
  );
});

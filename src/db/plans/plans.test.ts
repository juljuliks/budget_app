jest.mock('@/shared/navigation/navigation', () => ({ navigateWhenReady: jest.fn() }));

import { getDb } from '@/db';
import { openDatabase } from '@/db/driver';
import { migrate, MIGRATIONS } from '@/db/migrations';
import {
  addPlanItem,
  currentYm,
  ensureMonthPlan,
  getPlanBudget,
  listPlan,
  monthIncome,
  monthRange,
  monthStats,
  periodStats,
  planHistory,
  lockedPctSetting,
  lockedSetting,
  setLockedAmount,
  removePlanItem,
  OverBudgetError,
  restorePlanItem,
  setLockedPct,
  setPlanAmount,
  setPlanBudget,
  setPlanPinned,
  storedBudget,
  takeLocked,
  ymOf,
} from '@/db/plans';
import { createCategory, deleteCategory, topUpCategoryId } from '@/db/categories';
import { addManualTransaction } from '@/db/transactions';
import { freshDb } from '@tests/helpers';
import { NEUTRAL_COLOR } from '@/domain/colors';

const NOW = currentYm(new Date());
const at = (year: number, month: number, day = 10) => Math.floor(new Date(year, month, day, 12).getTime() / 1000);
const spend = (
  amount: number,
  categoryId: number | null,
  year: number,
  month: number,
  kind: 'purchase' | 'refund' | 'deposit' | 'transfer' | 'withdrawal' = 'purchase',
  currency = 'GEL',
) =>
  addManualTransaction({ amount_minor: amount, category_id: categoryId, occurred_at: at(year, month), kind, currency });

const brief = (items: Awaited<ReturnType<typeof listPlan>>) =>
  items.map((i) => ({ id: i.category_id, limit: i.limit_minor, pinned: i.pinned, prev: i.previous_minor }));

beforeEach(() => freshDb());

describe('ymOf / monthRange', () => {
  test('normalizes month overflow', () => {
    expect(ymOf(2026, 12)).toBe('2027-01');
    expect(ymOf(2026, -1)).toBe('2025-12');
  });
  test('December -> January range', () => {
    const [from, to] = monthRange(2026, 11);
    expect(new Date(from * 1000)).toEqual(new Date(2026, 11, 1));
    expect(new Date(to * 1000)).toEqual(new Date(2027, 0, 1));
  });
});

describe('carry-over', () => {
  // future months so ensureMonthPlan always treats them as current/future
  const M1 = '2099-01',
    M2 = '2099-02',
    M3 = '2099-03';

  test("new month: a limit keeps its amount, a one-off payment doesn't come, removed ones stay out", async () => {
    await addPlanItem(M1, 1);
    await setPlanAmount(M1, 1, 30000);
    await addPlanItem(M1, 2);
    await setPlanAmount(M1, 2, 5000, 'fixed');
    await addPlanItem(M1, 3);
    await setPlanAmount(M1, 3, 7000);
    await removePlanItem(M1, 3);

    expect(brief(await listPlan(M2))).toEqual([{ id: 1, limit: 30000, pinned: false, prev: 30000 }]);
  });

  test('carries over from the latest planned month even if months were skipped', async () => {
    await addPlanItem(M1, 1);
    await setPlanAmount(M1, 1, 100);
    await setPlanPinned(M1, 1, true);
    expect(brief(await listPlan(M3))).toEqual([{ id: 1, limit: 100, pinned: true, prev: 100 }]);
  });

  test('a coming month looked at follows the months before it: their later budget, currency, items come in', async () => {
    await addPlanItem(M1, 1);
    await setPlanAmount(M1, 1, 100);
    await setPlanPinned(M1, 1, true);
    await listPlan(M2);
    await setPlanBudget(M1, 300000, 'USD');
    await setPlanAmount(M1, 1, 999);
    expect((await listPlan(M2))[0].limit_minor).toBe(999);
    expect(await storedBudget(M2)).toMatchObject({ amount_minor: 300000, currency: 'USD' });
  });

  test('a coming month changed by hand keeps its own amounts of the items not repeated; the budget follows, each time', async () => {
    await addPlanItem(M1, 2);
    await setPlanAmount(M1, 2, 100, 'fixed');
    await setPlanAmount(M2, 2, 500, 'fixed');
    await setPlanAmount(M1, 2, 999, 'fixed');
    expect((await listPlan(M2))[0].limit_minor).toBe(500);
    await setPlanBudget(M1, 300000, 'USD');
    await setPlanBudget(M1, 200000, 'EUR');
    expect(await storedBudget(M2)).toMatchObject({ amount_minor: 200000, currency: 'EUR' });
    // the budget of a past month stays its own
    await setPlanBudget('2000-01', 100, 'GEL');
    expect(await storedBudget(M2)).toMatchObject({ amount_minor: 200000 });
  });

  test('a repeating item: its amount, kind, «Как тратите» go on to the months planned already, each change; a one-off — gone from them', async () => {
    await addPlanItem(M1, 1);
    await setPlanAmount(M1, 1, 100, 'limit', 'GEL', 'day');
    await setPlanAmount(M2, 2, 500, 'fixed');
    await setPlanAmount(M3, 2, 500, 'fixed');
    const item = async (ym: string) => (await listPlan(ym)).find((i) => i.category_id === 1);
    expect(await item(M2)).toMatchObject({ limit_minor: 100, kind: 'limit', norm_period: 'day' });
    await setPlanAmount(M1, 1, 700, 'limit', 'GEL', 'week');
    expect(await item(M3)).toMatchObject({ limit_minor: 700, norm_period: 'week' });
    await setPlanAmount(M1, 1, 700, 'fixed');
    expect(await item(M2)).toBeUndefined();
    expect(await item(M3)).toBeUndefined();
    // the others there stay
    expect(brief(await listPlan(M2))).toEqual([{ id: 2, limit: 500, pinned: false, prev: null }]);
  });

  test('a repeating item removed is gone from the months after; "Отменить" puts it back there too; a past month moves nothing', async () => {
    await addPlanItem(M1, 1);
    await setPlanAmount(M1, 1, 100);
    await setPlanAmount(M2, 2, 500, 'fixed');
    const removed = (await removePlanItem(M1, 1))!;
    expect((await listPlan(M2)).map((i) => i.category_id)).toEqual([2]);
    await restorePlanItem(removed);
    expect((await listPlan(M2)).find((i) => i.category_id === 1)).toMatchObject({ limit_minor: 100 });
    await setPlanAmount('2000-01', 1, 5);
    await setPlanPinned('2000-01', 1, true);
    expect((await listPlan(M2)).find((i) => i.category_id === 1)).toMatchObject({ limit_minor: 100 });
  });

  test('editing the current month does not touch the previous one', async () => {
    await addPlanItem(M1, 1);
    await setPlanAmount(M1, 1, 100);
    await setPlanPinned(M1, 1, true);
    await setPlanAmount(M2, 1, 500);
    await addPlanItem(M2, 4);
    expect(brief(await listPlan(M1))).toEqual([{ id: 1, limit: 100, pinned: true, prev: null }]);
  });

  test('deleted categories are not carried over', async () => {
    await addPlanItem(M1, 1);
    await setPlanPinned(M1, 1, true);
    await setPlanAmount(M1, 1, 100);
    await deleteCategory(1, null, M2);
    expect(await listPlan(M2)).toEqual([]);
    // the earlier month keeps it
    expect(brief(await listPlan(M1))).toEqual([{ id: 1, limit: 100, pinned: true, prev: null }]);
  });

  test('past months are never auto-initialized', async () => {
    await addPlanItem(M1, 1);
    await setPlanPinned(M1, 1, true);
    await setPlanAmount(M1, 1, 100);
    await ensureMonthPlan('2098-06', '2099-05');
    const db = await getDb();
    expect(await db.get("SELECT * FROM plan_months WHERE ym = '2098-06'")).toBeUndefined();
  });

  test('deleting a category removes its plan items from the current month on', async () => {
    const id = await createCategory('Спорт');
    await addPlanItem(M1, id);
    await deleteCategory(id, null, M1);
    expect(await listPlan(M1)).toEqual([]);
  });
});

describe('monthStats', () => {
  test('uses the month plan; amount 0 counts as "no limit"', async () => {
    const now = new Date();
    const [y, m] = [now.getFullYear(), now.getMonth()];
    await addPlanItem(NOW, 1);
    await setPlanAmount(NOW, 1, 10000);
    await addPlanItem(NOW, 2); // no amount yet
    await spend(2500, 1, y, m);
    await spend(500, 1, y, m, 'refund');
    await spend(99999, null, y, m, 'deposit');
    await spend(999, 1, y, m, 'purchase', 'USD');

    const s = await monthStats(y, m);
    expect(s.planned_minor).toBe(10000);
    expect(s.spent_minor).toBe(2000);
    expect(s.categories).toEqual([expect.objectContaining({ category_id: 1, spent_minor: 2000, limit_minor: 10000 })]);
    expect(s.other_currencies).toEqual([{ currency: 'USD', spent_minor: 999 }]);
  });

  test('each category carries its chart color; uncategorized is neutral', async () => {
    await spend(100, 1, 2026, 7);
    await spend(50, null, 2026, 7);
    const byId = new Map((await monthStats(2026, 7)).categories.map((c) => [c.category_id, c.color]));
    expect(byId.get(1)).toMatch(/^#[0-9a-f]{6}$/);
    expect(byId.get(null)).toBe(NEUTRAL_COLOR);
  });
});

describe('adding a category takes its last planned amount', () => {
  const M1 = '2099-01',
    M3 = '2099-03';

  test('amount and kind come from the last month that planned it; an explicit amount wins', async () => {
    await setPlanAmount(M1, 1, 30000, 'fixed');
    await removePlanItem('2099-02', 1); // February plans without it
    await addPlanItem(M3, 1);
    expect((await listPlan(M3)).find((i) => i.category_id === 1)).toEqual(
      expect.objectContaining({ limit_minor: 30000, kind: 'fixed' }),
    );
    await addPlanItem(M3, 2, 0);
    expect((await listPlan(M3)).find((i) => i.category_id === 2)!.limit_minor).toBe(0);
  });

  test('starts empty when the last amount no longer fits the amount to distribute', async () => {
    await setPlanAmount(M1, 1, 30000);
    await removePlanItem('2099-02', 1);
    await setPlanBudget(M3, 20000);
    await addPlanItem(M3, 1);
    expect((await listPlan(M3)).find((i) => i.category_id === 1)!.limit_minor).toBe(0);
  });
});

describe('plan item kind (limit / fixed payment)', () => {
  const M1 = '2099-01',
    M2 = '2099-02';

  test("new items are limits; kind is set with the amount, kept when omitted; a one-off payment isn't carried over", async () => {
    await addPlanItem(M1, 1);
    expect((await listPlan(M1))[0].kind).toBe('limit');
    await setPlanAmount(M1, 1, 50000, 'fixed');
    await setPlanAmount(M1, 1, 60000);
    expect((await listPlan(M1))[0]).toEqual(expect.objectContaining({ limit_minor: 60000, kind: 'fixed' }));
    expect(await listPlan(M2)).toEqual([]);
  });

  test('month stats carry the kind; no plan -> null', async () => {
    const now = new Date();
    await setPlanAmount(NOW, 1, 1000, 'fixed');
    await spend(300, 2, now.getFullYear(), now.getMonth());
    const s = await monthStats(now.getFullYear(), now.getMonth());
    const byId = new Map(s.categories.map((c) => [c.category_id, c.plan_kind]));
    expect(byId.get(1)).toBe('fixed');
    expect(byId.get(2)).toBeNull();
  });
});

describe('amount to distribute', () => {
  const M1 = '2099-01',
    M2 = '2099-02';

  test('caps the plan: an item amount over the free remainder is refused', async () => {
    await setPlanBudget(M1, 100000);
    await addPlanItem(M1, 1);
    await setPlanAmount(M1, 1, 60000);
    await addPlanItem(M1, 2);
    await expect(setPlanAmount(M1, 2, 50000)).rejects.toHaveProperty('planned_minor', 110000);
    await setPlanAmount(M1, 2, 40000); // exactly the rest
    await setPlanAmount(M1, 1, 50000); // lowering is always fine
    expect((await listPlan(M1)).map((i) => i.limit_minor)).toEqual([50000, 40000]);
  });

  test('cannot be set below what is already planned; null removes the cap', async () => {
    await addPlanItem(M1, 1);
    await setPlanAmount(M1, 1, 60000);
    await expect(setPlanBudget(M1, 50000)).rejects.toHaveProperty('budget_minor', 50000);
    expect(await getPlanBudget(M1)).toBeNull();
    await setPlanBudget(M1, 60000);
    expect(await getPlanBudget(M1)).toMatchObject({ amount_minor: 60000, currency: 'GEL' });
    await setPlanBudget(M1, null);
    await setPlanAmount(M1, 1, 99999999);
    expect(await getPlanBudget(M1)).toBeNull();
  });

  test('stats "＋ В план": setting an amount adds the item; over the free amount nothing is added', async () => {
    await setPlanBudget(M1, 100000);
    await addPlanItem(M1, 1);
    await setPlanAmount(M1, 1, 70000);
    await expect(setPlanAmount(M1, 2, 40000)).rejects.toHaveProperty('planned_minor', 110000);
    expect((await listPlan(M1)).map((i) => i.category_id)).toEqual([1]);
    await setPlanAmount(M1, 2, 30000);
    expect((await listPlan(M1)).map((i) => [i.category_id, i.limit_minor])).toEqual([
      [1, 70000],
      [2, 30000],
    ]);
  });

  test('carries over to the next month', async () => {
    await setPlanBudget(M1, 300000);
    expect(await getPlanBudget(M2)).toMatchObject({ amount_minor: 300000, currency: 'GEL' });
  });

  test('carries over to the next month in the same non-GEL currency', async () => {
    await setPlanBudget(M1, 300000, 'USD');
    expect(await getPlanBudget(M2)).toMatchObject({ amount_minor: 300000, currency: 'USD' });
  });

  test('month income = the deposits of the month in "Пополнение счёта" (GEL; no rate: not counted)', async () => {
    const topUp = (await topUpCategoryId())!;
    await spend(250000, topUp, 2099, 0, 'deposit');
    await spend(1000, topUp, 2099, 0, 'deposit', 'USD');
    await spend(500, null, 2099, 0);
    await spend(3000, null, 2099, 0, 'deposit'); // without a category: not counted
    await spend(7000, topUp, 2099, 1, 'deposit');
    expect(await monthIncome(M1)).toBe(250000);
  });

  test('history carries the amount', async () => {
    await setPlanBudget(NOW, 200000);
    expect((await planHistory())[0]).toEqual(expect.objectContaining({ ym: NOW, budget_minor: 200000 }));
  });
});

describe('«🔒 Отложить сразу», % of the budget', () => {
  const M1 = '2099-01',
    M2 = '2099-02';
  const row = async (ym: string) =>
    (await getDb()).get<{ l: number; p: number | null; t: number }>(
      'SELECT locked_minor AS l, locked_pct AS p, locked_taken_minor AS t FROM plan_months WHERE ym = ?',
      [ym],
    );

  test("the month's 🔒 is its % of the budget; a new month takes the settings' %; a new amount — 🔒 follows", async () => {
    await setLockedPct(15, NOW);
    expect(await lockedPctSetting()).toBe(15);
    await setPlanBudget(M1, 200000, 'GEL');
    expect(await storedBudget(M1)).toEqual(
      expect.objectContaining({ locked_minor: 30000, locked_pct: 15, locked_taken_minor: 0, plannable_minor: 170000 }),
    );
    // made from M1: the settings' % of the budget carried
    expect(await getPlanBudget(M2)).toEqual(
      expect.objectContaining({ amount_minor: 200000, locked_minor: 30000, locked_pct: 15 }),
    );
    await setPlanBudget(M1, 300000, 'GEL');
    expect((await storedBudget(M1))!.locked_minor).toBe(45000);
    // the coming month made from it again: the new amount, its 🔒 by the %
    expect((await getPlanBudget(M2))!.locked_minor).toBe(45000);
  });

  test("✏️ in a month's budget: its own % or amount — a new value in the settings leaves it; the settings' own — follows it", async () => {
    const { setLockedAmount } = require('@/db/plans');
    await setLockedPct(10, NOW);
    await setPlanBudget(M1, 200000, 'GEL', undefined, undefined, undefined, undefined, 20);
    await setPlanBudget(M2, 200000, 'GEL', undefined, undefined, undefined, undefined, 10);
    await setLockedPct(0, NOW);
    expect(await row(M1)).toMatchObject({ p: 20 });
    expect(await row(M2)).toMatchObject({ p: 0 });
    // an amount of its own: kept too; the settings' amount typed — follows it
    await setPlanBudget(M1, 200000, 'GEL', undefined, undefined, 5000);
    await setLockedAmount(7000, 'GEL', NOW);
    await setPlanBudget(M2, 200000, 'GEL', undefined, undefined, 7000);
    await setLockedPct(10, NOW);
    expect(await row(M1)).toMatchObject({ l: 5000, p: null });
    expect(await row(M2)).toMatchObject({ p: 10 });
  });

  test('not set: nothing locked, the month has no %', async () => {
    expect(await lockedPctSetting()).toBeNull();
    await setPlanBudget(M1, 200000, 'GEL');
    expect(await row(M1)).toEqual({ l: 0, p: null, t: 0 });
  });

  test('«Вычесть из сбережений» takes from 🔒 this month only: remembered as taken, a new % keeps it', async () => {
    await setLockedPct(15, NOW);
    await setPlanBudget(M1, 200000, 'GEL');
    await addPlanItem(M1, 1);
    // 180 000 when 170 000 is free: 10 000 of 🔒
    await setPlanAmount(M1, 1, 180000, undefined, undefined, undefined, true);
    expect(await row(M1)).toEqual({ l: 20000, p: 15, t: 10000 });
    await takeLocked(M1, 5000);
    expect(await row(M1)).toEqual({ l: 15000, p: 15, t: 15000 });
    expect((await storedBudget(M1))!.locked_taken_minor).toBe(15000);
    // 20%: 40 000 less what was taken — 25 000, more than the plan leaves (200 000 − 180 000): 20 000
    await setLockedPct(20, NOW);
    const b = (await storedBudget(M1))!;
    expect(b.locked_minor).toBe(20000);
    expect(b.plannable_minor).toBe(180000);
  });

  test('a new %: less — the rest goes to «Сэкономлено»; more — 🔒 grows by what is free, not past it', async () => {
    await setLockedPct(20, NOW);
    await setPlanBudget(M1, 100000, 'GEL');
    await addPlanItem(M1, 1);
    await setPlanAmount(M1, 1, 70000);
    await setLockedPct(10, NOW);
    expect(await storedBudget(M1)).toEqual(expect.objectContaining({ locked_minor: 10000, plannable_minor: 90000 }));
    // 30% — 30 000, all that is free; 40% — still 30 000
    await setLockedPct(30, NOW);
    expect((await storedBudget(M1))!.locked_minor).toBe(30000);
    await setLockedPct(40, NOW);
    expect((await storedBudget(M1))!.locked_minor).toBe(30000);
  });

  test('a new %: the current, coming and past months not closed — anew; a closed one keeps its %', async () => {
    const db = await getDb();
    await db.run(`INSERT INTO plan_months (ym, budget_minor, budget_currency, locked_minor, locked_pct) VALUES
      ('2098-10', 100000, 'GEL', 10000, 10), ('2098-11', 100000, 'GEL', 10000, 10), ('2098-12', 100000, 'GEL', 10000, 10)`);
    await db.run("INSERT INTO month_closes (ym, closed_at) VALUES ('2098-11', 1)");
    await setLockedPct(25, '2098-12');
    expect(
      await db.all("SELECT ym, locked_minor AS l, locked_pct AS p FROM plan_months WHERE ym < '2099' ORDER BY ym"),
    ).toEqual([
      { ym: '2098-10', l: 25000, p: 25 },
      { ym: '2098-11', l: 10000, p: 10 },
      { ym: '2098-12', l: 25000, p: 25 },
    ]);
  });

  test('the plan back down (a large operation deleted, its category put back): what it took from 🔒 comes back', async () => {
    await setLockedPct(15, NOW);
    await setPlanBudget(M1, 200000, 'GEL');
    await addPlanItem(M1, 1);
    await addPlanItem(M1, 2);
    await setPlanAmount(M1, 1, 180000, undefined, undefined, undefined, true);
    expect(await row(M1)).toEqual({ l: 20000, p: 15, t: 10000 });
    // 175 000: 5 000 of it no longer needed
    await setPlanAmount(M1, 1, 175000);
    expect(await row(M1)).toEqual({ l: 25000, p: 15, t: 5000 });
    // back to 170 000: all of it; lower still — nothing more than was taken
    await setPlanAmount(M1, 1, 100000);
    expect(await row(M1)).toEqual({ l: 30000, p: 15, t: 0 });
    // taken again, then the item out of the plan: back too
    await setPlanAmount(M1, 2, 80000, undefined, undefined, undefined, true);
    expect(await row(M1)).toEqual({ l: 20000, p: 15, t: 10000 });
    await removePlanItem(M1, 2);
    expect(await row(M1)).toEqual({ l: 30000, p: 15, t: 0 });
  });

  test("0% typed after the plan took from 🔒: nothing locked, nothing comes back later; the next month — the settings' %", async () => {
    await setLockedPct(15, NOW);
    await setPlanBudget(M1, 200000, 'GEL');
    await addPlanItem(M1, 1);
    await setPlanAmount(M1, 1, 180000, undefined, undefined, undefined, true);
    expect(await row(M1)).toEqual({ l: 20000, p: 15, t: 10000 });
    await setPlanBudget(M1, 200000, 'GEL', undefined, undefined, undefined, undefined, 0);
    expect(await row(M1)).toEqual({ l: 0, p: 0, t: 0 });
    // the plan back down: nothing to give back
    await setPlanAmount(M1, 1, 100000);
    expect((await getPlanBudget(M1))!.locked_minor).toBe(0);
    expect(await getPlanBudget(M2)).toEqual(expect.objectContaining({ locked_pct: 15, locked_minor: 30000 }));
    // a lower % than was taken: taken as far as it has it — 5% is 10 000, all of it taken by the plan
    await setPlanBudget(M1, 200000, 'GEL', undefined, undefined, undefined, undefined, 15);
    await setPlanAmount(M1, 1, 185000, undefined, undefined, undefined, true);
    expect(await row(M1)).toEqual({ l: 15000, p: 15, t: 15000 });
    await setPlanBudget(M1, 200000, 'GEL', undefined, undefined, undefined, undefined, 5);
    expect(await row(M1)).toEqual({ l: 0, p: 5, t: 10000 });
    await setPlanAmount(M1, 1, 100000);
    expect((await getPlanBudget(M1))!.locked_minor).toBe(10000);
  });

  test("the budget sheet: this month's own % (any) or amount; the next month keeps its own", async () => {
    await setLockedPct(15, NOW);
    await setPlanBudget(M1, 200000, 'GEL');
    await setPlanBudget(M2, 200000, 'GEL');
    await setPlanBudget(M1, 200000, 'GEL', undefined, undefined, undefined, undefined, 7);
    expect(await row(M1)).toEqual({ l: 14000, p: 7, t: 0 });
    expect(await row(M2)).toEqual(expect.objectContaining({ p: 15 }));
    // an amount: exactly it, no %
    await setPlanBudget(M1, 200000, 'GEL', undefined, undefined, 12345);
    expect(await row(M1)).toEqual({ l: 12345, p: null, t: 0 });
    expect(await row(M2)).toEqual(expect.objectContaining({ p: 15 }));
    // more than the plan leaves: refused
    await addPlanItem(M1, 1);
    await setPlanAmount(M1, 1, 150000);
    await expect(
      setPlanBudget(M1, 200000, 'GEL', undefined, undefined, undefined, undefined, 30),
    ).rejects.toBeInstanceOf(OverBudgetError);
  });

  test('an amount in the settings: the months lock it, a new month too; a % again — the amount forgotten', async () => {
    await setLockedPct(15, NOW);
    await setPlanBudget(M1, 200000, 'GEL');
    await setLockedAmount(25000, 'GEL', NOW);
    expect(await lockedSetting()).toEqual({ kind: 'amount', minor: 25000, currency: 'GEL' });
    expect(await lockedPctSetting()).toBeNull();
    expect(await row(M1)).toEqual({ l: 25000, p: null, t: 0 });
    // a new month made from M1: the settings' amount
    expect(await getPlanBudget(M2)).toEqual(expect.objectContaining({ locked_minor: 25000, locked_pct: null }));
    await setLockedPct(10, NOW);
    expect(await lockedSetting()).toEqual({ kind: 'pct', pct: 10 });
    expect(await row(M1)).toEqual({ l: 20000, p: 10, t: 0 });
  });

  test('an amount of its own (an old month): kept when the budget changes', async () => {
    await setPlanBudget(M1, 300000, 'GEL', 0, true, 50000);
    expect(await row(M1)).toEqual({ l: 50000, p: null, t: 0 });
    await setPlanBudget(M1, 400000, 'GEL');
    expect((await storedBudget(M1))!.locked_minor).toBe(50000);
  });
});

describe('planHistory', () => {
  test('lists every month from the first transaction to now with plan vs spent', async () => {
    const now = new Date();
    const back2 = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    await spend(1000, 1, back2.getFullYear(), back2.getMonth());
    await spend(300, 1, now.getFullYear(), now.getMonth());
    await addPlanItem(NOW, 1);
    await setPlanAmount(NOW, 1, 800);

    const h = await planHistory();
    expect(h.map((x) => x.ym)).toEqual([
      NOW,
      ymOf(now.getFullYear(), now.getMonth() - 1),
      ymOf(back2.getFullYear(), back2.getMonth()),
    ]);
    expect(h[0]).toEqual({
      ym: NOW,
      planned_minor: 800,
      spent_minor: 300,
      budget_minor: null,
      locked_minor: 0,
      unplanned_minor: 0,
      close: null,
      unpaid_fixed_minor: 0,
      funds_minor: 0,
      released: [],
    });
    expect(h[1]).toEqual(expect.objectContaining({ planned_minor: 0, spent_minor: 0 }));
    expect(h[2]).toEqual(expect.objectContaining({ planned_minor: 0, spent_minor: 1000 }));
  });

  test('the savings of a month: 🔒, the share outside the plan; this month — the obligatory still to pay', async () => {
    const now = new Date();
    await setPlanBudget(NOW, 500000, 'GEL', 10, true, 100000);
    const rent = await createCategory('Аренда', '🏠', null);
    await setPlanAmount(NOW, rent, 150000, 'fixed');
    await spend(50000, rent, now.getFullYear(), now.getMonth());
    expect((await planHistory())[0]).toEqual(
      expect.objectContaining({
        budget_minor: 500000,
        locked_minor: 100000,
        close: null,
        unplanned_minor: 50000,
        unpaid_fixed_minor: 100000,
      }),
    );
  });

  test('empty DB has no history', async () => {
    expect(await planHistory()).toEqual([]);
  });
});

test('migration 3 turns the old standing plan into pinned items of the current month', async () => {
  const db = openDatabase(':memory:');
  await migrate(db, MIGRATIONS.slice(0, 2));
  await db.run('INSERT INTO budgets (category_id, limit_minor) VALUES (1, 5000), (2, 700)');
  await migrate(db);
  expect(await db.all('SELECT ym, category_id, limit_minor, pinned FROM plan_items ORDER BY category_id')).toEqual([
    { ym: NOW, category_id: 1, limit_minor: 5000, pinned: 1 },
    { ym: NOW, category_id: 2, limit_minor: 700, pinned: 1 },
  ]);
  expect(await db.get("SELECT name FROM sqlite_master WHERE name = 'budgets'")).toBeUndefined();
});

test('period stats list the planned categories even with nothing spent, after the spent ones', async () => {
  const bars = await createCategory('Бары');
  const food = await createCategory('Еда');
  const taxi = await createCategory('Такси');
  await spend(500, food, 2025, 9, 'purchase');
  const day = { from: at(2025, 9) - 3600, to: at(2025, 9) + 3600 };
  const s = await periodStats(day.from, day.to, 'GEL', [taxi, bars]);
  expect(s.categories.map((c) => [c.name, c.spent_minor])).toEqual([
    ['Еда', 500],
    ['Бары', 0],
    ['Такси', 0],
  ]);
  expect(s.spent_minor).toBe(500);
  // nothing spent at all: the planned ones
  const empty = await periodStats(day.from - 86400, day.from - 3600, 'GEL', [taxi, bars]);
  expect(empty.categories.map((c) => [c.name, c.spent_minor])).toEqual([
    ['Бары', 0],
    ['Такси', 0],
  ]);
  expect((await periodStats(day.from - 86400, day.from - 3600, 'GEL')).categories).toEqual([]);
});

describe('the unplanned share of the budget', () => {
  const { getPlanBudget, setPlanBudget, setPlanAmount, ensureMonthPlan } = require('@/db/plans');
  const { getDb } = require('@/db');
  const cat = async (name: string) =>
    (await (await getDb()).run('INSERT INTO categories (name) VALUES (?)', [name])).lastInsertRowid;

  test('the plan can take only the budget minus the share; the share carries over', async () => {
    const food = await cat('Еда');
    await setPlanBudget('2026-10', 100000, 'GEL', 20);
    expect(await getPlanBudget('2026-10')).toMatchObject({
      amount_minor: 100000,
      unplanned_pct: 20,
      plannable_minor: 80000,
    });
    await setPlanAmount('2026-10', food, 80000);
    await expect(setPlanAmount('2026-10', food, 80001)).rejects.toHaveProperty('budget_minor', 80000);
    // more share than the plan leaves: refused
    await expect(setPlanBudget('2026-10', 100000, 'GEL', 30)).rejects.toHaveProperty('budget_minor', 70000);
    // the amount changed without a share: the stored one is kept
    await setPlanBudget('2026-10', 110000, 'GEL');
    expect(await getPlanBudget('2026-10')).toMatchObject({ unplanned_pct: 20, plannable_minor: 88000 });
    await ensureMonthPlan('2026-11', '2026-10');
    expect(await getPlanBudget('2026-11')).toMatchObject({ amount_minor: 110000, unplanned_pct: 20 });
  });

  test("«Покрыть перерасход»: on top of the share, this month only; what is past it, in the budget's currency", async () => {
    const { addUnplannedCover, unplannedOver } = require('@/db/plans');
    const food = await cat('Еда');
    const [y, m] = NOW.split('-').map(Number);
    await setPlanBudget(NOW, 100000, 'GEL', 10);
    await setPlanAmount(NOW, food, 60000);
    await spend(14000, null, y, m - 1);
    expect(await unplannedOver(NOW)).toBe(4000);
    await addUnplannedCover(NOW, 3000);
    expect(await getPlanBudget(NOW)).toMatchObject({
      unplanned_pct: 10,
      unplanned_minor: null,
      unplanned_cover_minor: 3000,
      plannable_minor: 87000,
    });
    expect(await unplannedOver(NOW)).toBe(1000);
    // "Отменить": never below 0
    await addUnplannedCover(NOW, -5000);
    expect((await getPlanBudget(NOW)).unplanned_cover_minor).toBe(0);
    await addUnplannedCover(NOW, 3000);
    const [ny, nm] = [m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1];
    const next = `${ny}-${String(nm).padStart(2, '0')}`;
    expect(await getPlanBudget(next)).toMatchObject({
      unplanned_pct: 10,
      unplanned_cover_minor: 0,
      plannable_minor: 90000,
    });
  });

  test('«Покрыть из плана»: off a limit, no more than is left of it by its own spending', async () => {
    const { coverFromLimit } = require('@/db/plans');
    const cafe = await cat('Кафе');
    const [y, m] = NOW.split('-').map(Number);
    await setPlanBudget(NOW, 100000, 'GEL', 10);
    await setPlanAmount(NOW, cafe, 30000);
    await spend(25000, cafe, y, m - 1);
    expect(await coverFromLimit(NOW, cafe, 8000)).toEqual({ covered: 5000, was: 30000 });
    expect(await getPlanBudget(NOW)).toMatchObject({ unplanned_cover_minor: 5000 });
    expect(
      (
        await (
          await getDb()
        ).get('SELECT limit_minor AS l FROM plan_items WHERE ym = ? AND category_id = ?', [NOW, cafe])
      ).l,
    ).toBe(25000);
    // nothing left
    expect(await coverFromLimit(NOW, cafe, 8000)).toBeNull();
  });
});

describe('savings', () => {
  const { monthStats, getPlanBudget, setPlanBudget, ensureMonthPlan } = require('@/db/plans');
  const { topUpCategoryId, deleteCategory, updateCategory, getCategory } = require('@/db/categories');
  const { addManualTransaction } = require('@/db/transactions');
  const { getDb } = require('@/db');

  test('money moved to one\'s own account ("Между своими картами") is not spending', async () => {
    const own = (await (await getDb()).get("SELECT id FROM categories WHERE system = 'own'")).id;
    const at = Math.floor(new Date('2026-10-03T12:00:00').getTime() / 1000);
    await addManualTransaction({ amount_minor: 5000, category_id: own, occurred_at: at });
    await addManualTransaction({ amount_minor: 1000, category_id: null, occurred_at: at });
    const stats = await monthStats(2026, 9, 'GEL');
    expect(stats.spent_minor).toBe(1000);
  });

  test('a system category keeps its name and cannot be deleted', async () => {
    const topUp = await topUpCategoryId();
    await updateCategory(topUp, { name: 'Другое имя', emoji: '💰', typeId: null });
    expect(await getCategory(topUp)).toMatchObject({ name: 'Пополнение счёта', emoji: '💰' });
    await expect(deleteCategory(topUp, null)).rejects.toThrow();
  });

  test('the leftover goes to savings by default; the choice carries over', async () => {
    await setPlanBudget('2026-10', 100000, 'GEL');
    expect(await getPlanBudget('2026-10')).toMatchObject({ to_savings: true });
    await setPlanBudget('2026-10', 100000, 'GEL', 0, false);
    await ensureMonthPlan('2026-11', '2026-10');
    expect(await getPlanBudget('2026-11')).toMatchObject({ to_savings: false });
  });
});

describe('locked for savings', () => {
  const { getPlanBudget, setPlanBudget, setPlanAmount, ensureMonthPlan } = require('@/db/plans');
  const { getDb } = require('@/db');
  test("the plan can take neither the share outside it nor what is locked; a new month — the settings' % (none: nothing)", async () => {
    const food = (await (await getDb()).run("INSERT INTO categories (name) VALUES ('Еда')")).lastInsertRowid;
    await setPlanBudget('2026-10', 100000, 'GEL', 10, true, 20000);
    expect(await getPlanBudget('2026-10')).toMatchObject({ locked_minor: 20000, plannable_minor: 70000 });
    await setPlanAmount('2026-10', food, 70000);
    await expect(setPlanAmount('2026-10', food, 70001)).rejects.toHaveProperty('budget_minor', 70000);
    await expect(setPlanBudget('2026-10', 100000, 'GEL', 10, true, 20001)).rejects.toHaveProperty(
      'planned_minor',
      70000,
    );
    await ensureMonthPlan('2026-11', '2026-10');
    expect(await getPlanBudget('2026-11')).toMatchObject({ locked_minor: 0, locked_pct: null });
  });
});

test("the share outside the plan as an amount of one's own", async () => {
  const { getPlanBudget, setPlanBudget, unplannedOf } = require('@/db/plans');
  await setPlanBudget('2026-10', 100000, 'GEL', 0, true, 0, 12345);
  const b = await getPlanBudget('2026-10');
  expect(unplannedOf(b)).toBe(12345);
  expect(b.plannable_minor).toBe(100000 - 12345);
  await setPlanBudget('2026-10', 100000, 'GEL', 20, true, 0, null);
  expect(unplannedOf(await getPlanBudget('2026-10'))).toBe(20000);
});

describe('the currency of a new plan item', () => {
  beforeEach(() => freshDb());
  test("the app's (Настройки → Валюта), not the budget's; one entered in another keeps it", async () => {
    const { setSetting } = require('@/db/settings');
    const ym = '2099-01';
    await setPlanBudget(ym, 100000, 'USD');
    await setSetting('display_currency', 'GEL');
    await addPlanItem(ym, 1);
    await setPlanAmount(ym, 2, 5000);
    await setPlanAmount(ym, 3, 2000, undefined, 'EUR');
    expect((await listPlan(ym)).map((i) => [i.category_id, i.currency])).toEqual([
      [1, 'GEL'],
      [2, 'GEL'],
      [3, 'EUR'],
    ]);
  });
});

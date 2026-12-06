// A repeating item out of one month's plan only («Только в этом месяце», db/plans/skips): the months after keep it and
// carry it on, the regular payments don't count it back, «Отменить» and putting it in again end it; «Совсем» — gone on.
jest.mock('../../src/shared/navigation/navigation', () => ({ navigateWhenReady: jest.fn() }));

import { getDb } from '../../src/db';
import {
  addPlanItem,
  countRegularItems,
  ensureMonthPlan,
  itemRepeats,
  listPlan,
  refreshRecurringItem,
  removePlanItem,
  setPlanAmount,
  setPlanBudget,
  setRegularItem,
  skipPlanMonth,
  unskipPlanMonth,
} from '../../src/db/plans';
import { freshDb } from '../helpers';

beforeEach(() => freshDb());

const M1 = '2099-01',
  M2 = '2099-02',
  M3 = '2099-03',
  M4 = '2099-04';
const ids = async (ym: string) => (await listPlan(ym)).map((i) => i.category_id);
const amount = async (ym: string, id: number) => (await listPlan(ym)).find((i) => i.category_id === id)?.limit_minor;

/** a limit of 300 ₾ on category 1 from M1, repeating; M2 planned already */
async function limit() {
  await setPlanBudget(M1, 500000, 'GEL');
  await addPlanItem(M1, 1);
  await setPlanAmount(M1, 1, 30000);
  await getDb().then((db) => db.run("UPDATE categories SET plan_kind = 'limit' WHERE id = 1"));
  await ensureMonthPlan(M2);
}

test('a limit out of one month only: the month without it, the next ones keep it; a new month made after it — too', async () => {
  await limit();
  expect(await itemRepeats(M1, 1)).toBe(true);
  expect(await skipPlanMonth(M1, 1)).toBe(true);
  expect(await ids(M1)).not.toContain(1);
  expect(await amount(M2, 1)).toBe(30000);
  // M3 is made from M2; were M2 the skipped one, from what it had
  await skipPlanMonth(M2, 1);
  await ensureMonthPlan(M3);
  expect(await amount(M3, 1)).toBe(30000);
  expect(await ids(M2)).not.toContain(1);
});

test('«Отменить»: back as it was; put in that month again — the skip ends', async () => {
  await limit();
  await skipPlanMonth(M1, 1);
  await unskipPlanMonth(M1, 1);
  expect(await amount(M1, 1)).toBe(30000);
  await skipPlanMonth(M1, 1);
  await addPlanItem(M1, 1);
  await setPlanAmount(M1, 1, 20000);
  const db = await getDb();
  expect(await db.all('SELECT ym FROM plan_skips')).toEqual([]);
});

test('a change in an earlier month follows into the month skipped (still skipped); «Совсем» there — gone on, skips too', async () => {
  await limit();
  await ensureMonthPlan(M3);
  await skipPlanMonth(M2, 1);
  await setPlanAmount(M1, 1, 40000);
  expect(await ids(M2)).not.toContain(1);
  expect(await amount(M3, 1)).toBe(40000);
  // M4 made from M3, M3 skipped: M3's new amount kept with the skip
  await skipPlanMonth(M3, 1);
  await ensureMonthPlan(M4);
  expect(await amount(M4, 1)).toBe(40000);
  await removePlanItem(M1, 1);
  const db = await getDb();
  expect(await db.all('SELECT ym FROM plan_skips')).toEqual([]);
  expect(await ids(M4)).not.toContain(1);
});

test('a regular payment within the month: not counted back into the month skipped; the next one has it', async () => {
  await setPlanBudget(M1, 500000, 'GEL');
  await setRegularItem(M1, 2, { every: 'day', weekdays: 0, unit_minor: 500, until: null }, 'GEL');
  await ensureMonthPlan(M2);
  await skipPlanMonth(M1, 2);
  // the schedule changed: counted again everywhere but there
  await setRegularItem(M2, 2, { every: 'day', weekdays: 0, unit_minor: 600, until: null }, 'GEL');
  await countRegularItems(M1, await getDb());
  expect(await ids(M1)).not.toContain(2);
  expect(await amount(M2, 2)).toBe(28 * 600);
});

test('a category with regular payments: its charges not counted back into the month skipped', async () => {
  const db = await getDb();
  await setPlanBudget(M1, 500000, 'GEL');
  await db.run('UPDATE categories SET recurring = 1 WHERE id = 3');
  await db.run(`INSERT INTO recurring_payments (category_id, merchant_key, name, amount_minor, currency, period_months, due, since_ym, created_at)
    VALUES (3, NULL, 'Квартира', 60000, 'GEL', 1, '${M1}-05', '${M1}', 0)`);
  await refreshRecurringItem(M1);
  expect(await amount(M1, 3)).toBe(60000);
  expect(await itemRepeats(M1, 3)).toBe(true);
  await skipPlanMonth(M1, 3);
  await refreshRecurringItem(M1);
  expect(await ids(M1)).not.toContain(3);
  await ensureMonthPlan(M2);
  expect(await amount(M2, 3)).toBe(60000);
});

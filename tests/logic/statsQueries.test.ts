jest.mock('../../src/shared/navigation/navigation', () => ({ navigateWhenReady: jest.fn() }));

import { getDb } from '../../src/db';
import { createCategory } from '../../src/db/categories';
import { monthStats, periodStats, setPlanAmount } from '../../src/db/plans';
import { queryCounter } from '../../src/db/transaction';
import { addManualTransaction } from '../../src/db/transactions';
import { unplannedMonth } from '../../src/entities/plan/model/unplanned';
import { rangeToUnix } from '../../src/shared/lib/dateRange';
import { loadNorms } from '../../src/stats/norms';
import { freshDb } from '../helpers';

// The stats' query budget: what a screen of stats asks the database, counted on the connection. It was 80 for a day
// and 65 for a month before the norms read the plans and the spending once (db/plans/normsData.ts).

const at = (day: string) => Math.floor(new Date(`${day}T12:00:00`).getTime() / 1000);

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date('2026-10-15T12:00:00'), advanceTimers: true });
  await freshDb();
  const db = await getDb();
  for (let d = 1; d <= 15; d++)
    await db.run("INSERT INTO fx_rates (date, currency, gel_per_unit) VALUES (?, 'USD', 2.7)", [
      `2026-10-${String(d).padStart(2, '0')}`,
    ]);
  const rhythms = ['day', 'week', '2weeks', 'month'] as const;
  for (let i = 0; i < 8; i++) {
    const id = await createCategory(`Категория ${i}`);
    await setPlanAmount('2026-10', id, 50000, 'limit', 'GEL', rhythms[i % 4]);
    for (let d = 1; d <= 15; d += 2) {
      await addManualTransaction({
        amount_minor: 1000 + i,
        category_id: id,
        occurred_at: at(`2026-10-${String(d).padStart(2, '0')}`),
        kind: 'purchase',
        currency: i % 3 ? 'GEL' : 'USD',
      });
    }
  }
});
afterEach(() => jest.useRealTimers());

/** The other stats screens' budgets: the numbers at stage 6 (REFACTOR_PLAN.md), a little over. */
// «План» was 63 with the 6 months' income read a month at a time (db/plans/income.ts)
const BUDGET = { plan: 42, history: 12, trends: 10, report: 55 };
// QUERIES_OUT=<file>: each test's count, to set these by
const counted: Record<string, number> = {};
afterAll(() => {
  if (process.env.QUERIES_OUT) require('fs').writeFileSync(process.env.QUERIES_OUT, JSON.stringify(counted));
});

/** Queries `load` runs. */
async function count(load: () => Promise<unknown>): Promise<number> {
  const before = queryCounter.count;
  await load();
  const n = queryCounter.count - before;
  counted[expect.getState().currentTestName ?? '?'] = n;
  return n;
}

test('a day of stats against the plan: the norms, the day, the month outside the plan', async () => {
  const range = { from: '2026-10-14', to: '2026-10-14' };
  const { from, to } = rangeToUnix(range);
  const n = await count(async () => {
    const norms = await loadNorms(range, 'GEL');
    await Promise.all([periodStats(from, to, 'GEL', [...norms.byCategory.keys()]), unplannedMonth(norms, 'GEL')]);
  });
  expect(n).toBeLessThanOrEqual(20);
});

test("a month of stats: the month and today's norms", async () => {
  const n = await count(async () => {
    await monthStats(2026, 9, 'GEL');
    await loadNorms({ from: '2026-10-15', to: '2026-10-15' }, 'GEL');
  });
  // 19: one look for the subscriptions saved up for (db/recurring/saving.ts)
  expect(n).toBeLessThanOrEqual(19);
});

test("«Итоги года»: the year's spending read once, not a month at a time", async () => {
  const { yearReport } = require('../../src/db/yearReport');
  const n = await count(() => yearReport(2026, 'GEL', '2026-10'));
  // 22 for a month of plan and spending: the history, the year's spending, the plans, the impulses at once
  expect(n).toBeLessThanOrEqual(30);
});

test("«План»: the plan, its budget, the income and the month's spending", async () => {
  const p = require('../../src/db/plans');
  const n = await count(() =>
    Promise.all([
      p.listPlan('2026-10', 'GEL'),
      p.getPlanBudget('2026-10'),
      p.monthIncome('2026-10', 'GEL'),
      p.planConverter('2026-10'),
      p.monthStats(2026, 9, 'GEL'),
      p.ensureMonthPlan('2026-10').then(() => p.planCurrency('2026-10')),
      p.averageIncome('2026-10', 'GEL'),
    ]),
  );
  expect(n).toBeLessThanOrEqual(BUDGET.plan);
});

test('«История по месяцам»: the months of the year at once', async () => {
  const { planHistory } = require('../../src/db/plans');
  const n = await count(() => planHistory('2026-10', 'GEL'));
  expect(n).toBeLessThanOrEqual(BUDGET.history);
});

test('«Динамика трат»: the 7 months read once', async () => {
  const { trendsData } = require('../../src/db/plans');
  const n = await count(() => trendsData('GEL', 7));
  expect(n).toBeLessThanOrEqual(BUDGET.trends);
});

test('«Отчёт за месяц»', async () => {
  const { monthReport } = require('../../src/db/report');
  const n = await count(() => monthReport('2026-10', 'GEL'));
  expect(n).toBeLessThanOrEqual(BUDGET.report);
});

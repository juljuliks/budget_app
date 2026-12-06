// What the month's report says (features/month-report/model/reportView): what to improve, what is good, their year.
import { reportView } from '../../src/features/month-report/model/reportView';
import type { MonthReport } from '../../src/db/report';

const report = (p: Partial<MonthReport>): MonthReport =>
  ({
    currency: 'GEL',
    hasPlan: true,
    saved: 50000,
    previousSaved: null,
    spent: 150000,
    budget: 200000,
    toSavings: true,
    overLimitsTotal: 0,
    overLimits: [],
    unplannedOver: 0,
    unplannedSpent: 0,
    unplannedShare: 0,
    unplannedOfSpending: 0,
    review: false,
    uncategorizedCount: 0,
    unpaid: [],
    locked: 0,
    lockedTouched: 0,
    savedInPlan: 0,
    underPlan: [],
    couldSaveMore: 0,
    topUnplanned: [],
    average: null,
    estimate: [],
    savedFrom: null,
    ...p,
  }) as unknown as MonthReport;

test("the overspends add up; a year of them — the latest months' average × 12, said in ⓘ", () => {
  const one = [{ ym: '2026-10', saved: 0, bad: 55000, good: 0 }];
  const v = reportView(report({ overLimitsTotal: 15000, unplannedOver: 40000, estimate: one }), 'GEL');
  expect(v.improve).toBe(true);
  expect(v.badMonth).toBe(55000);
  expect(v.yearInfo(v.badParts, 'bad', '−', '…')).toBe(
    'Перерасход лимитов 150 ₾ + вне плана сверх доли 400 ₾ = 550 ₾ за месяц; × 12 ≈ −6 600 ₾. …',
  );
  const three = [
    { ym: '2026-10', saved: 0, bad: 55000, good: 0 },
    { ym: '2026-09', saved: 0, bad: 30000, good: 0 },
    { ym: '2026-08', saved: 0, bad: 40000, good: 0 },
  ];
  const w = reportView(report({ overLimitsTotal: 15000, unplannedOver: 40000, estimate: three }), 'GEL');
  expect(w.badAvg).toBeCloseTo(41666.67);
  expect(w.yearInfo(w.badParts, 'bad', '−', '…')).toBe(
    'Перерасход лимитов 150 ₾ + вне плана сверх доли 400 ₾ = 550 ₾ за месяц. В среднем за 3 мес. (октябрь 550 ₾, ' +
      'сентябрь 300 ₾, август 400 ₾) — 417 ₾ в месяц; × 12 ≈ −5 000 ₾. …',
  );
});

test('outside the plan past its share — to improve (one story with the limits); within it — good', () => {
  expect(
    reportView(report({ unplannedOver: 10000, unplannedSpent: 30000, unplannedShare: 20000 }), 'GEL'),
  ).toMatchObject({ improve: true, within: false });
  expect(reportView(report({ unplannedSpent: 15000, unplannedShare: 20000, review: true }), 'GEL')).toMatchObject({
    improve: false,
    within: true,
    good: true,
  });
});

test('payments not paid: good, not in the year', () => {
  const v = reportView(
    report({ unpaid: [{ id: 1, name: 'Аренда', emoji: null, spent: 0, limit: 80000, type_name: null }] }),
    'GEL',
  );
  expect(v).toMatchObject({ improve: false, good: true, unpaid: 80000, goodMonth: 0 });
});

test('more put aside than the month before: good (not in the year); less: to improve', () => {
  expect(reportView(report({ saved: 60000, previousSaved: 50000 }), 'GEL')).toMatchObject({
    better: 10000,
    worse: 0,
    goodMonth: 0,
    good: true,
  });
  expect(reportView(report({ saved: 40000, previousSaved: 50000 }), 'GEL')).toMatchObject({
    better: 0,
    worse: 10000,
    improve: true,
  });
});

test('nothing overspent and the limits kept: only good', () => {
  const v = reportView(report({}), 'GEL');
  expect([v.improve, v.good]).toEqual([false, true]);
});

test('outside the plan: what the share was and what went past it', () => {
  expect(reportView(report({ unplannedSpent: 30000, unplannedShare: 20000 }), 'GEL').unplannedInfo).toContain(
    'сверх неё — 100 ₾: эти деньги не отложились.',
  );
});

// A regular payment within the month (every day, on weekdays) and "Дата окончания": the times in a month, the carry-over
// of it and of a limit repeated each month, a repeating payment's charges up to its end; the category's own payment is its
// calendar only; "Подписки" of a category turned on and off.
jest.mock('@/shared/navigation/navigation', () => ({ navigateWhenReady: jest.fn() }));

import {
  addPlanItem,
  daysBits,
  listPlan,
  markedDays,
  setPlanAmount,
  setPlanPinned,
  setRegularItem,
  timesInMonth,
} from '@/db/plans';
import { monthCharges, nextCharge, paymentDays, savingFor } from '@/db/recurring';
import { regularNote } from '@/screens/stats/plan/model/regularNote';
import { freshDb } from '@tests/helpers';
import { everyMonths, MONTHLY, WEEKLY } from '@/domain/period';

beforeEach(() => freshDb());

// October 2026: the 1st a Thursday — 31 days, 4 Mondays (5, 12, 19, 26), 5 Thursdays
const MON = 1,
  THU = 1 << 3;

describe('the times in a month', () => {
  test("every day — the month's days; on weekdays — those of them; none after the end", () => {
    expect(timesInMonth('2026-10', 'day', 0)).toBe(31);
    expect(timesInMonth('2026-02', 'day', 0)).toBe(28);
    expect(timesInMonth('2026-10', 'week', MON)).toBe(4);
    expect(timesInMonth('2026-10', 'week', MON | THU)).toBe(9);
    expect(timesInMonth('2026-10', 'week', 0)).toBe(0);
    // the end on the 15th: the 5th and 12th Mondays, the first 15 days
    expect(timesInMonth('2026-10', 'week', MON, '2026-10-15')).toBe(2);
    expect(timesInMonth('2026-10', 'day', 0, '2026-10-15')).toBe(15);
    expect(timesInMonth('2026-10', 'day', 0, '2026-09-30')).toBe(0);
  });
});

describe('the days marked in the calendar («Отметить в календаре»)', () => {
  test('instead of the schedule: those days only, none after the end; the bits and the days back and forth', () => {
    const marked = daysBits(['2026-10-03', '2026-10-10', '2026-10-31']);
    expect(markedDays('2026-10', marked)).toEqual(['2026-10-03', '2026-10-10', '2026-10-31']);
    expect(timesInMonth('2026-10', 'week', MON, null, marked)).toBe(3);
    expect(timesInMonth('2026-10', 'day', 0, '2026-10-15', marked)).toBe(2);
    expect(timesInMonth('2026-10', 'day', 0, null, 0)).toBe(0);
  });

  test('in the plan: «по календарю», the times by the amount, the next of the days marked', () => {
    const item = { every: 'week' as const, weekdays: MON, unit_minor: 2000, until: null, currency: 'GEL' as const };
    const days = daysBits(['2026-10-03', '2026-10-17', '2026-10-20']);
    expect(regularNote({ ...item, days }, '2026-10', '2026-10-15')).toBe('по календарю · 3 × 20\u00a0₾ · 17 окт');
    expect(regularNote(item, '2026-10', '2026-10-15')).toBe('пн · 4 × 20\u00a0₾ · 19 окт');
  });

  test("that month's only: the next ones by the schedule; kept while the schedule is the same, an earlier month changed too", async () => {
    const M1 = '2099-01',
      M2 = '2099-02';
    const daily = (unit: number) => ({ every: 'day' as const, weekdays: 0, unit_minor: unit, until: null });
    const item = async (ym: string) => (await listPlan(ym)).find((i) => i.category_id === 1);
    await setRegularItem(M1, 1, daily(500), 'GEL');
    await listPlan(M2);
    await setRegularItem(M1, 1, daily(500), 'GEL', false, daysBits([`${M1}-02`, `${M1}-09`, `${M1}-16`]));
    expect(await item(M1)).toMatchObject({ limit_minor: 1500, days: daysBits([`${M1}-02`, `${M1}-09`, `${M1}-16`]) });
    expect(await item(M2)).toMatchObject({ limit_minor: 28 * 500, days: null });
    // the amount each time changed: the days marked stay
    await setRegularItem(M1, 1, daily(600), 'GEL');
    expect(await item(M1)).toMatchObject({ limit_minor: 1800 });
    // February's own days: January changed after — February keeps them
    await setRegularItem(M2, 1, daily(600), 'GEL', false, daysBits([`${M2}-01`]));
    await setRegularItem(M1, 1, daily(700), 'GEL');
    expect(await item(M2)).toMatchObject({ limit_minor: 700, days: daysBits([`${M2}-01`]) });
    // another schedule: by it again
    await setRegularItem(M1, 1, { every: 'week', weekdays: MON, unit_minor: 700, until: null }, 'GEL');
    expect(await item(M1)).toMatchObject({ days: null, limit_minor: timesInMonth(M1, 'week', MON) * 700 });
  });
});

describe("the category's own payment: its calendar, not its operations", () => {
  test("its charges up to yesterday are done; today's and later ones are waited for; none before its day or after its end", async () => {
    const own = { merchant_key: null, period: MONTHLY, due: '2026-08-05', until: null };
    const days = (await paymentDays([own], undefined, '2026-10-05'))(own);
    expect(days).toEqual(['2026-08-05', '2026-09-05']);
    expect(nextCharge(own.due, own.period, days, '2026-10-05')).toBe('2026-10-05');
    const ended = { ...own, until: '2026-08-31' };
    expect((await paymentDays([ended], undefined, '2026-10-05'))(ended)).toEqual(['2026-08-05']);
    // without a day — nothing
    expect((await paymentDays([{ ...own, due: null }], undefined, '2026-10-05'))({ ...own, due: null })).toEqual([]);
  });
});

describe('a monthly regular payment saved without a day', () => {
  test('the coming months counted from its charges get its amount by hand; other kinds and past months stay', async () => {
    const { getDb } = require('@/db');
    const { setUndatedAhead } = require('@/db/plans');
    const db = await getDb();
    await db.run(`INSERT INTO plan_items (ym, category_id, limit_minor, kind, currency) VALUES
      ('2099-01', 1, 80000, 'fixed', 'GEL'), ('2099-02', 1, 0, 'subs', 'GEL'), ('2099-03', 1, 5000, 'limit', 'GEL'), ('2098-12', 1, 0, 'subs', 'GEL')`);
    await setUndatedAhead('2099-01', 1, 80000, 'GEL');
    expect(await db.all('SELECT ym, kind, limit_minor FROM plan_items WHERE category_id = 1 ORDER BY ym')).toEqual([
      { ym: '2098-12', kind: 'subs', limit_minor: 0 },
      { ym: '2099-01', kind: 'fixed', limit_minor: 80000 },
      { ym: '2099-02', kind: 'fixed', limit_minor: 80000 },
      { ym: '2099-03', kind: 'limit', limit_minor: 5000 },
    ]);
  });
});

describe('carry-over', () => {
  // future months: ensureMonthPlan treats them as current or coming
  const M1 = '2099-01',
    M2 = '2099-02',
    M3 = '2099-03';

  test('a regular payment: its month the times by the amount; always carried over — the next month its own days; its end ends it', async () => {
    await setRegularItem(M1, 1, { every: 'day', weekdays: 0, unit_minor: 500, until: null }, 'GEL');
    await setRegularItem(M1, 2, { every: 'week', weekdays: MON, unit_minor: 3000, until: `${M1}-31` }, 'GEL');
    expect(
      (await listPlan(M1)).map((i) => ({ id: i.category_id, limit: i.limit_minor, kind: i.kind, every: i.every })),
    ).toEqual([
      { id: 1, limit: 31 * 500, kind: 'fixed', every: 'day' },
      { id: 2, limit: timesInMonth(M1, 'week', MON) * 3000, kind: 'fixed', every: 'week' },
    ]);
    // February 2099: 28 days; the weekly one ended with January — not there
    expect(
      (await listPlan(M2)).map((i) => ({
        id: i.category_id,
        limit: i.limit_minor,
        every: i.every,
        unit: i.unit_minor,
      })),
    ).toEqual([{ id: 1, limit: 28 * 500, every: 'day', unit: 500 }]);
  });

  test('"Дата окончания": a regular payment counts its days up to it and isn\'t carried past it; a limit stops repeating', async () => {
    await setRegularItem(M1, 1, { every: 'day', weekdays: 0, unit_minor: 500, until: `${M2}-10` }, 'GEL');
    await addPlanItem(M1, 2);
    await setPlanAmount(M1, 2, 30000);
    await setPlanPinned(M1, 2, true, `${M1}-31`);
    expect(
      (await listPlan(M2)).map((i) => ({ id: i.category_id, limit: i.limit_minor, pinned: i.pinned, until: i.until })),
    ).toEqual([
      // February: up to the 10th; the limit — after its end: not carried any more
      { id: 1, limit: 10 * 500, pinned: true, until: `${M2}-10` },
    ]);
    expect((await listPlan(M3)).map((i) => i.category_id)).toEqual([]);
  });

  test('another kind saved: no longer a regular payment', async () => {
    await setRegularItem(M1, 1, { every: 'day', weekdays: 0, unit_minor: 500, until: null }, 'GEL');
    await setPlanAmount(M1, 1, 20000, 'fixed');
    expect((await listPlan(M1))[0]).toMatchObject({ limit_minor: 20000, every: null, unit_minor: null });
  });
});

describe("a repeating payment's end", () => {
  test("no charges after it: the month's, the next one, what is saved for", () => {
    expect(monthCharges('2026-10-05', MONTHLY, '2026-11', [], '2026-10-01', '2026-11-30')).toEqual([
      { day: '2026-11-05', done: false },
    ]);
    expect(monthCharges('2026-10-05', MONTHLY, '2026-12', [], '2026-10-01', '2026-11-30')).toEqual([]);
    // weekly: the month's charges up to the 15th
    expect(monthCharges('2026-10-01', WEEKLY, '2026-10', [], '2026-10-01', '2026-10-15').map((c) => c.day)).toEqual([
      '2026-10-01',
      '2026-10-08',
      '2026-10-15',
    ]);
    expect(nextCharge('2026-10-05', MONTHLY, [], '2026-10-20', '2026-10-31')).toBeNull();
    expect(nextCharge('2026-10-05', MONTHLY, [], '2026-10-20', '2026-12-31')).toBe('2026-11-05');
    expect(savingFor('2026-10-05', everyMonths(12), '2026-11', [], '', '2027-06-30')).toBeNull();
    expect(savingFor('2026-10-05', everyMonths(12), '2026-11', [], '')).toBe('2027-10-05');
  });
});

// A repeating payment's period (domain/period.ts) and its columns in recurring_payments (db/recurring/period.ts).
import {
  everyMonths,
  everyWeeks,
  isMonthly,
  MONTHLY,
  monthsOf,
  ONCE,
  rarerThanMonthly,
  samePeriod,
  WEEKLY,
} from '@/domain/period';
import { periodColumns, periodOf, withPeriod } from '@/db/recurring/period';

test('the same period: by unit and count, not by the object', () => {
  expect(samePeriod(everyMonths(3), everyMonths(3))).toBe(true);
  expect(samePeriod(everyMonths(3), everyMonths(6))).toBe(false);
  expect(samePeriod(WEEKLY, MONTHLY)).toBe(false);
  expect(samePeriod({ unit: 'once' }, ONCE)).toBe(true);
  expect(samePeriod(ONCE, MONTHLY)).toBe(false);
});

test('how often: monthly, rarer than monthly', () => {
  expect([MONTHLY, everyMonths(3), WEEKLY, ONCE].map(isMonthly)).toEqual([true, false, false, false]);
  expect([MONTHLY, everyMonths(2), everyMonths(12), WEEKLY, everyWeeks(5), ONCE].map(rarerThanMonthly)).toEqual([
    false,
    true,
    true,
    false,
    false,
    false,
  ]);
});

test('its length in months: a week is 12/52 of one, once — none', () => {
  expect(monthsOf(everyMonths(12))).toBe(12);
  expect(monthsOf(everyWeeks(2))).toBeCloseTo(24 / 52);
  expect(monthsOf(ONCE)).toBeNull();
});

test("the table's columns and back: a one-off one keeps 1, an unknown unit is months", () => {
  expect([MONTHLY, everyWeeks(2), everyMonths(12), ONCE].map(periodColumns)).toEqual([
    [1, 'month'],
    [2, 'week'],
    [12, 'month'],
    [1, 'once'],
  ]);
  expect(periodOf('week', 2)).toEqual(everyWeeks(2));
  expect(periodOf('once', 1)).toEqual(ONCE);
  expect(periodOf('month', 6)).toEqual(everyMonths(6));
  expect(periodOf('year', 2)).toEqual(everyMonths(2));
  expect(withPeriod({ id: 7, period_unit: 'week', period_months: 1 })).toEqual({ id: 7, period: WEEKLY });
});

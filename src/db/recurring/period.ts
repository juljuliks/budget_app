// A repeating payment's period in the table: a count (period_months) and its unit (period_unit); in the code — a Period
// (domain/period.ts).
import { everyMonths, everyWeeks, ONCE, Period, PeriodUnit } from '../../domain/period';

/** The period's columns of a row of recurring_payments (`s` — its alias with the dot, 's.'). */
export const periodSql = (s = '') => `${s}period_unit, ${s}period_months`;

type PeriodRow = { period_unit: string; period_months: number };

/** A period of the table's columns (a unit it doesn't know — months). */
export const periodOf = (unit: string, count: number): Period =>
  unit === 'once' ? ONCE : unit === 'week' ? everyWeeks(count) : everyMonths(count);

/** A row read with periodSql: its period in place of the two columns. */
export function withPeriod<R extends PeriodRow>({
  period_unit,
  period_months,
  ...rest
}: R): Omit<R, keyof PeriodRow> & { period: Period } {
  return { ...rest, period: periodOf(period_unit, period_months) };
}

/** The table's count and unit of a period (a one-off one keeps 1). */
export const periodColumns = (p: Period): [number, PeriodUnit] => (p.unit === 'once' ? [1, 'once'] : [p.every, p.unit]);

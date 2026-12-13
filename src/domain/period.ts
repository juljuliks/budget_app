// How often a repeating payment is charged or a fund repeats: once (on its day only), or every N weeks or months — the
// same two things recurring_payments keeps (period_unit, period_months; db/recurring/period.ts).

export type PeriodUnit = 'once' | 'week' | 'month';

export type Period = { readonly unit: 'once' } | { readonly unit: 'week' | 'month'; readonly every: number };

/** One that repeats: every N weeks or months. */
export type Repeating = Exclude<Period, { unit: 'once' }>;

export const ONCE: Period = { unit: 'once' };
export const everyWeeks = (every: number): Period => ({ unit: 'week', every });
export const everyMonths = (every: number): Period => ({ unit: 'month', every });
export const WEEKLY = everyWeeks(1);
export const MONTHLY = everyMonths(1);

/** The same period (periods are values: `===` compares objects). */
export const samePeriod = (a: Period, b: Period) =>
  a.unit === b.unit && (a.unit === 'once' || a.every === (b as { every: number }).every);

/** Charged once a month exactly. */
export const isMonthly = (p: Period) => p.unit === 'month' && p.every === 1;

/** Charged every 2 months or rarer (a fund saves up for such a charge). */
export const rarerThanMonthly = (p: Period) => p.unit === 'month' && p.every > 1;

/** Its length in months: a week is 12/52 of one; once — null. */
export const monthsOf = (p: Period): number | null =>
  p.unit === 'once' ? null : p.unit === 'month' ? p.every : (p.every * 12) / 52;

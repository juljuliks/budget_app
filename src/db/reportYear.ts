// The months a month's report estimates a year from: this one and the ones before it with a budget and data (up to
// AVERAGE_MONTHS), what each put aside, lost past its plan and saved in it — the year is their average × 12.
import { getDb } from './index';
import { Currency } from './fx';
import {
  getPlanBudget,
  monthRange,
  monthStats,
  parseYm,
  planConverter,
  unplannedOf,
  unplannedSpent,
  ymOf,
} from './plans';

/** the months the year's estimate averages */
export const AVERAGE_MONTHS = 3;
/** a month "has data" when its first operation is on this day or earlier (not a month the app was installed late in) */
const DATA_FROM_DAY = 15;
/** an overspend under this share of its plan is noise (a rate change, a tip): not in the report */
const OVER_TOLERANCE = 0.05;

type Stats = Awaited<ReturnType<typeof monthStats>>;
type StatsCategory = Stats['categories'][number];

/** a category past its plan (beyond the noise) */
export const isOver = (c: StatsCategory) =>
  c.limit_minor !== null && c.spent_minor > c.limit_minor * (1 + OVER_TOLERANCE);
/** spending outside the plan past its share (within the noise — 0) */
export const pastShare = (outside: number, share: number) =>
  outside > share * (1 + OVER_TOLERANCE) ? outside - share : 0;
/** a limit that spent less than planned */
export const isUnder = (c: StatsCategory) =>
  c.plan_kind === 'limit' && c.limit_minor !== null && c.spent_minor < c.limit_minor;

export const previousYm = (ym: string) => {
  const { year, month } = parseYm(ym);
  return month === 0 ? ymOf(year - 1, 11) : ymOf(year, month - 1);
};

/** What was put aside in `ym` (budget − spending), in `currency`; null without a budget. */
export async function savedIn(
  ym: string,
  currency: Currency,
): Promise<{ budget: number | null; saved: number | null; stats: Stats }> {
  const { year, month } = parseYm(ym);
  const [stats, budget, conv] = await Promise.all([
    monthStats(year, month, currency),
    getPlanBudget(ym),
    planConverter(ym),
  ]);
  const amount = budget ? conv(budget.amount_minor, budget.currency, currency) : null;
  return { budget: amount, saved: amount === null ? null : amount - stats.spent_minor, stats };
}

/** Whether `ym` has operations from its first half on (DATA_FROM_DAY). */
export async function hasDataIn(ym: string): Promise<boolean> {
  const { year, month } = parseYm(ym);
  const [from, to] = monthRange(year, month);
  const db = await getDb();
  const first = (
    await db.get<{ at: number | null }>(
      'SELECT min(occurred_at) AS at FROM transactions WHERE occurred_at >= ? AND occurred_at < ?',
      [from, to],
    )
  )?.at;
  return first != null && new Date(first * 1000).getDate() <= DATA_FROM_DAY;
}

/** A month of the estimate: what it put aside, lost past its plan (limits, outside the plan past its share), saved in it. */
export type EstimateMonth = { ym: string; saved: number; bad: number; good: number };

/** What `ym` lost past its plan and saved in it (limits under plan), in `currency`. */
async function leaksOf(ym: string, stats: Stats, currency: Currency): Promise<{ bad: number; good: number }> {
  const [b, conv] = await Promise.all([getPlanBudget(ym), planConverter(ym)]);
  const share = b ? (conv(unplannedOf(b), b.currency, currency) ?? 0) : 0;
  const over = stats.categories.filter(isOver).reduce((a, c) => a + c.spent_minor - c.limit_minor!, 0);
  const good = stats.categories.filter(isUnder).reduce((a, c) => a + c.limit_minor! - c.spent_minor, 0);
  return { bad: over + pastShare(unplannedSpent(stats), share), good };
}

type Known = { ym: string; saved: number | null; stats: Stats };

/** The months the year's estimate averages: this one, the one before and the third back — each with a budget and data. */
export async function estimateMonths(current: Known, prev: Known, currency: Currency): Promise<EstimateMonth[]> {
  const known: Array<{ ym: string; saved: number; stats: Stats }> = [];
  if (current.saved !== null) known.push({ ...current, saved: current.saved });
  if (prev.saved !== null) known.push({ ...prev, saved: prev.saved });
  if (known.length === 2) {
    const third = previousYm(prev.ym);
    const [t, tData] = await Promise.all([savedIn(third, currency), hasDataIn(third)]);
    if (t.saved !== null && tData) known.push({ ym: third, saved: t.saved, stats: t.stats });
  }
  return Promise.all(
    known.map(async (m) => ({ ym: m.ym, saved: m.saved, ...(await leaksOf(m.ym, m.stats, currency)) })),
  );
}

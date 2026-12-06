import type { Currency } from '../db/fx';
import { NormPeriod, NormPlanItem, NormsData, normsData, parseYm, PlanKind, regularDays, ymOf } from '../db/plans';
import {
  DayKey,
  dayKeyOf,
  DayRange,
  daysByMonth,
  daysInMonth,
  normWindow,
  parseDayKey,
  rangeDays,
} from '@/shared/lib/dateRange';
import { RHYTHM_DAYS } from '@/shared/lib/dates';

/**
 * One month's share of a limit, rebalanced on what is left: (the month's plan − spent in that month before these
 * days) / the days left in the month from them × the days that fall into it. Overspending earlier in the month
 * lowers it, spending less raises it; 0 when the month has no plan (or nothing is left).
 */
export type NormPart = {
  ym: string;
  days: number;
  dim: number;
  limit: number;
  /** spent in this month before these days */
  spentBefore: number;
  /** days of the month from the first of these days to its end */
  daysLeft: number;
  norm: number;
  /** the plan's flat share before rebalancing: plan / days in the month × days */
  flat: number;
};

/**
 * Norms for a period. Every day gets its own month's plan / days in that month, so a period or a rhythm window
 * across two months (a week from Sep 28 to Oct 4) is counted by both plans; a month where the category has no plan
 * counts as 0. The share of the month's plan and the colors are about the month the period ends in.
 */
export type Norms = {
  /** the month the period ends in: 'YYYY-MM' */
  ym: string;
  /** the flexible categories' norm for the period (fixed and month-rhythm ones aren't split by days) */
  total: number;
  /** their spending in the period */
  flexSpent: number;
  /** those categories, for the explanation */
  flex: Array<{ id: number; name: string; parts: NormPart[]; norm: number; spent: number }>;
  byCategory: Map<
    number,
    {
      name: string;
      kind: PlanKind;
      /** the plan for the month the period ends in (0 if none) */
      monthLimit: number;
      /** spending in the period's part in that month (for the share of the month's plan) */
      spent: number;
      /**
       * the norm checked over the category's own rhythm window (see normWindow), across months if it spans two; the
       * window's spending is net: below 0 when more came back than was spent
       */
      rhythm: NormPeriod;
      window: DayRange;
      windowParts: NormPart[];
      windowNorm: number;
      windowSpent: number;
      /**
       * The limit for the viewed days themselves, as it was at their start (a share of the rhythm's limit when the period is
       * shorter: a day of a weekly limit is 1/7 of it), and the spending in them. Empty / 0 for fixed and month-rhythm ones.
       */
      periodParts: NormPart[];
      periodNorm: number;
      periodSpent: number;
      /**
       * How the period moved the limit per the category's rhythm (a day / week / 2 weeks) in the month it ends in:
       * what's left of the month's plan over the days left, at the period's start and after its end. null for a
       * month rhythm; `after` null on the month's last day (no days left).
       */
      effect: { before: number; after: number | null } | null;
    }
  >;
  /** spending from the 1st of the month up to the period's end: can a period's overspend still fit the month? */
  monthToDate: Map<number | null, number>;
};

/** One category's limit in `Norms`. */
export type CategoryNorm = Norms['byCategory'] extends Map<number, infer V> ? V : never;

/** The viewed period is a part of a rhythm window (a day of a weekly limit): it is measured as the whole window. */
export const isPartOfWindow = (window: DayRange, range: DayRange) =>
  window.from !== range.from || window.to !== range.to;

/** The months a period's norms may look at: its own, and one on each side (a rhythm window reaches into them). */
function monthsAround(range: DayRange): string[] {
  const f = parseYm(range.from.slice(0, 7)),
    t = parseYm(range.to.slice(0, 7));
  const last = ymOf(t.year, t.month + 1);
  const out: string[] = [];
  for (let i = -1, m = ymOf(f.year, f.month - 1); m <= last; m = ymOf(f.year, f.month + ++i)) out.push(m);
  return out;
}

/** Each category's net sum over the days of `r`: negative when more came back (refunds) than was spent. */
function netIn(data: NormsData, r: DayRange): Map<number | null, number> {
  const sums = new Map<number | null, number>();
  for (let d = parseDayKey(r.from); dayKeyOf(d) <= r.to; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    for (const [k, v] of data.byDay.get(dayKeyOf(d)) ?? []) sums.set(k, (sums.get(k) ?? 0) + v);
  }
  return sums;
}

/** Spending by category over the days of `r`, as the period stats list it: a positive sum, or a transfer's negative one. */
function spentIn(data: NormsData, r: DayRange): Map<number | null, number> {
  return new Map([...netIn(data, r)].filter(([k, v]) => v > 0 || (v < 0 && k !== null && data.transfer.has(k))));
}

/** `clipFrom` clips each category's rhythm window to not start before this date (pass the month start in monthly stats). */
export async function loadNorms(range: DayRange, currency: Currency, clipFrom?: DayKey): Promise<Norms> {
  const ym = range.to.slice(0, 7);
  const monthStart = `${ym}-01`;
  const data = await normsData(monthsAround(range), currency);
  const spentCache = new Map<string, Map<number | null, number>>();
  const spentOver = (r: DayRange) => {
    const key = `${r.from}|${r.to}`;
    if (!spentCache.has(key)) spentCache.set(key, spentIn(data, r));
    return spentCache.get(key)!;
  };
  const planOf = (m: string): Map<number, NormPlanItem> => data.plans.get(m) ?? new Map<number, NormPlanItem>();
  const dayBefore = (k: DayKey) => {
    const d = parseDayKey(k);
    return dayKeyOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1));
  };
  const partsOf = (id: number, r: DayRange): NormPart[] => {
    const out: NormPart[] = [];
    for (const [m, days] of daysByMonth(r)) {
      const item = planOf(m).get(id);
      const limit = item?.limit ?? 0;
      const dim = daysInMonth(m);
      // a regular payment within the month: its own days among these, by each time's amount (not a share of the month)
      if (item?.regular) {
        const { every, weekdays, unit, until, days: marked } = item.regular;
        const n = regularDays(m, every, weekdays, until, marked).filter((d) => d >= r.from && d <= r.to).length;
        out.push({ ym: m, days, dim, limit, spentBefore: 0, daysLeft: dim, norm: n * unit, flat: n * unit });
        continue;
      }
      // the first of these days in this month, and what was spent in the month before it
      const first = r.from > `${m}-01` ? r.from : `${m}-01`;
      const firstDay = Number(first.slice(8, 10));
      const spentBefore = firstDay > 1 ? (spentOver({ from: `${m}-01`, to: dayBefore(first) }).get(id) ?? 0) : 0;
      const daysLeft = dim - firstDay + 1;
      const norm = limit > 0 ? (Math.max(0, limit - spentBefore) * days) / daysLeft : 0;
      out.push({ ym: m, days, dim, limit, spentBefore, daysLeft, norm, flat: (limit * days) / dim });
    }
    return out;
  };
  const sum = (parts: NormPart[]) => parts.reduce((a, p) => a + p.norm, 0);

  // the categories planned in any month of the period; kind and rhythm from the latest of them
  const months = [...daysByMonth(range).keys()];
  const items = new Map<number, NormPlanItem>();
  for (const m of months) for (const [id, item] of planOf(m)) items.set(id, item);

  const lastPlan = planOf(ym);
  const periodSpent = spentOver(range);
  // spent in the month before the period (the part of it in the month it ends in)
  const periodStartInMonth = range.from > monthStart ? range.from : monthStart;
  const beforePeriod =
    periodStartInMonth > monthStart
      ? spentOver({ from: monthStart, to: dayBefore(periodStartInMonth) })
      : new Map<number | null, number>();
  const partSpent = spentOver({ from: range.from > monthStart ? range.from : monthStart, to: range.to });
  const norms: Norms = {
    ym,
    total: 0,
    flexSpent: 0,
    flex: [],
    byCategory: new Map(),
    monthToDate: spentOver({ from: monthStart, to: range.to }),
  };
  for (const [id, { name, kind, rhythm }] of items) {
    // the overall pace under the donut: per day, without fixed and month-rhythm categories (one-off buys)
    const periodParts = kind === 'limit' && rhythm !== 'month' ? partsOf(id, range) : [];
    if (kind === 'limit' && rhythm !== 'month') {
      const parts = periodParts;
      const spent = periodSpent.get(id) ?? 0;
      norms.flex.push({ id, name, parts, norm: sum(parts), spent });
      norms.total += sum(parts);
      norms.flexSpent += spent;
    }
    const monthLimit = lastPlan.get(id)?.limit ?? 0;
    const win = normWindow(rhythm, range, clipFrom);
    const windowParts = rhythm === 'month' ? [] : partsOf(id, win);
    // the limit per rhythm at the period's start and after it: what's left of the plan / days left × rhythm days
    const dim = daysInMonth(ym);
    const perRhythm = (spentSoFar: number, firstDay: number) =>
      (Math.max(0, monthLimit - spentSoFar) / (dim - firstDay + 1)) *
      RHYTHM_DAYS[rhythm as Exclude<NormPeriod, 'month'>];
    const lastDay = Number(range.to.slice(8, 10));
    // a regular payment within the month: its days, not a limit moved by spending
    const effect =
      rhythm === 'month' || monthLimit <= 0 || lastPlan.get(id)?.regular
        ? null
        : {
            before: perRhythm(beforePeriod.get(id) ?? 0, Number(periodStartInMonth.slice(8, 10))),
            after: lastDay < dim ? perRhythm(norms.monthToDate.get(id) ?? 0, lastDay + 1) : null,
          };
    norms.byCategory.set(id, {
      name,
      kind,
      monthLimit,
      spent: partSpent.get(id) ?? 0,
      rhythm,
      window: win,
      windowParts,
      windowNorm: rhythm === 'month' ? monthLimit : sum(windowParts),
      // a refund in the window gives its money back to it: more came back than was spent — more left this week
      windowSpent: rhythm === 'month' ? (spentOver(win).get(id) ?? 0) : (netIn(data, win).get(id) ?? 0),
      periodParts,
      periodNorm: sum(periodParts),
      periodSpent: periodSpent.get(id) ?? 0,
      effect,
    });
  }
  return norms;
}

export type Pace = 'ok' | 'ahead' | 'over';

/**
 * ok: within the plan for these days. ahead: over it, but the month so far still fits the month's plan (can be
 * made up later). over: the month's plan is already exceeded.
 */
export function paceOf(spent: number, norm: number, monthToDate: number, monthLimit: number): Pace {
  if (spent <= norm) return 'ok';
  return monthToDate <= monthLimit ? 'ahead' : 'over';
}

/**
 * A flexible category's bar over its own rhythm: the week / two weeks / month the norm is about, not the viewed
 * period. `ratio` — spent of the norm in that window, `base` — the part spent before the viewed period (faded),
 * `marker` — how much of the window has passed by the period's end (where an even pace would be),
 * `end` — the window's last day when it goes on after the viewed period ("до вс").
 */
export function rhythmBar(
  plan: { rhythm: NormPeriod; window: DayRange; windowNorm: number; windowSpent: number },
  viewed: DayRange,
  viewedSpent: number,
): { ratio: number; base: number; marker?: number; end?: DayKey } {
  const { rhythm, window: win, windowNorm: norm, windowSpent: spent } = plan;
  // a month's norm is the whole month, its window only the days so far
  const span: DayRange =
    rhythm === 'month'
      ? { from: win.from, to: `${win.from.slice(0, 7)}-${String(daysInMonth(win.from.slice(0, 7))).padStart(2, '0')}` }
      : win;
  const total = rangeDays(span);
  const passed = rangeDays({ from: span.from, to: viewed.to < span.to ? viewed.to : span.to });
  const of = (v: number) => (norm > 0 ? v / norm : v > 0 ? 1 : 0);
  return {
    ratio: of(spent),
    base: of(Math.max(0, spent - Math.min(viewedSpent, spent))),
    marker: total > 1 ? passed / total : undefined,
    end: span.to > viewed.to ? span.to : undefined,
  };
}

/** The flat (not rebalanced) limit of these month parts. */
export function flatOf(parts: NormPart[]): number {
  return parts.reduce((a, p) => a + p.flat, 0);
}

/**
 * Whether a rebalanced limit is worth showing as changed ("113 ₾ → 95 ₾"): more than 5% off the plan's flat share.
 * 'down' — overspent earlier in the month, 'up' — spent less.
 */
export function limitChange(norm: number, flat: number): 'down' | 'up' | null {
  if (flat <= 0 || Math.abs(norm - flat) / flat <= 0.05) return null;
  return norm < flat ? 'down' : 'up';
}

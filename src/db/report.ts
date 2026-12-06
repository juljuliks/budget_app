import { getDb } from './index';
import { Currency } from './fx';
import {
  getPlanBudget,
  lockedPctSetting,
  monthIncome,
  monthRange,
  parseYm,
  planConverter,
  unplannedOf,
  unplannedSpent,
} from './plans';
import { EXPENSE_KINDS } from './spending';
import { SavingsPlanFact, savingsPlanFact } from './reportSavings';
import { MonthImpulse, monthImpulse } from './reportImpulse';
import { sqlList } from './sql';
import {
  EstimateMonth,
  estimateMonths,
  hasDataIn,
  isOver,
  isUnder,
  pastShare,
  previousYm,
  savedIn,
} from './reportYear';

export { AVERAGE_MONTHS } from './reportYear';

// The month's report (the notification on the 1st, «История», the stats of a past month): what was put aside and what
// kept more from being put aside — limits overspent, spending outside the plan past its share — and what that is a year.

/** "Пересмотрите" spending outside the plan: more than this share of all spending, … */
const REVIEW_SHARE_OF_SPENDING = 0.25;
/** … or its share of the budget exceeded by more than this */
const REVIEW_SHARE_EXCEEDED = 0.2;
/** the biggest categories outside the plan offered to plan */
const TOP_UNPLANNED = 3;

/** type_name: the report's blocks aren't by type, so a category is named with it ("Жизнь: Покупки") */
export type ReportCategory = {
  id: number | null;
  name: string;
  emoji: string | null;
  spent: number;
  limit: number;
  type_name: string | null;
};

export type MonthReport = {
  ym: string;
  currency: Currency;
  /** the month had a plan (a budget or a category with an amount): only then is there a report */
  hasPlan: boolean;
  /** null without a budget for the month */
  budget: number | null;
  /** what the plan's categories had (the funds' contributions aside) */
  planned: number;
  /** what came in (monthIncome): «Пришло», «N% дохода» */
  income: number;
  /** «🔒 Отложить сразу» of the month (its own %, else the settings'): «цель 15%»; null — not set */
  goalPct: number | null;
  spent: number;
  /** budget − spending; null without a budget */
  saved: number | null;
  /** the previous month's, to compare; null without one (no budget, or too few operations to compare) */
  previousSaved: number | null;
  /** put aside on average over the latest months with data (this one included, up to AVERAGE_MONTHS): the year's estimate */
  average: { saved: number; months: Array<{ ym: string; saved: number }> } | null;
  /**
   * the months the blocks' year is estimated from (those of `average`; none with data — this one alone): what each lost
   * past its plan (limits overspent, outside the plan past its share) and saved in it (limits under plan)
   */
  estimate: EstimateMonth[];
  /** the month has operations from its first half on: comparisons and "не оплачены" make sense */
  hasData: boolean;
  /** categories over their plan: spent − plan each */
  overLimits: ReportCategory[];
  overLimitsTotal: number;
  /** the share of the budget for spending outside the plan, and what was spent outside it */
  unplannedShare: number;
  unplannedSpent: number;
  /** spending outside the plan past its share (0 within it) */
  unplannedOver: number;
  /** what could have been put aside on top: the overspend of limits + spending outside the plan past its share */
  couldSaveMore: number;
  /** spending outside the plan of all spending, 0..1 */
  unplannedOfSpending: number;
  /** spending outside the plan is a lot: worth planning its biggest categories */
  review: boolean;
  topUnplanned: ReportCategory[];
  /** operations without a category: to sort out */
  uncategorizedCount: number;
  /** flexible categories that spent less than planned, together */
  savedInPlan: number;
  /** those categories, the biggest saving first */
  underPlan: ReportCategory[];
  /** obligatory payments with nothing paid this month */
  unpaid: ReportCategory[];
  /** the leftover goes to "Сбережения" (its "Итоги месяца" didn't keep it as is) */
  toSavings: boolean;
  /**
   * Where `saved` comes from, exactly (they add up to it): 🔒, what the plan left undistributed, what the planned categories
   * didn't spend (minus their overspend), what is left of the share outside the plan (minus spending past it), and the
   * funds' contributions as planned. All but 🔒 and the funds: "Сэкономлено".
   * null without a budget.
   */
  savedFrom: { locked: number; undistributed: number; plan: number; unplanned: number; funds: number } | null;
  /** a month over: its savings and funds, planned and put aside ("Итоги месяца"); null — on, or nothing to save */
  planFact: SavingsPlanFact | null;
  /** locked for savings (🔒) this month, in `currency`; 0 without a lock */
  locked: number;
  /** spending went into the locked savings by this much (spent more than budget − locked); 0 when untouched */
  lockedTouched: number;
  /** "Импульсивные покупки"; null — nothing answered this month */
  impulse: MonthImpulse | null;
  /**
   * «Отложено» is said in the month's budget currency: it and what one unit of `currency` is in it (the plan's rate);
   * null — the same currency, or no budget
   */
  savedIn: { currency: Currency; rate: number } | null;
};

/** What a month's report is in: its budget's currency; no budget — `fallback` (the app's). */
export async function reportCurrency(ym: string, fallback: Currency): Promise<Currency> {
  const c = (
    await (
      await getDb()
    ).get<{ c: string }>('SELECT budget_currency AS c FROM plan_months WHERE ym = ? AND budget_minor IS NOT NULL', [ym])
  )?.c;
  return c === 'GEL' || c === 'USD' || c === 'EUR' ? c : fallback;
}

/** "≈ 14 400 ₾ за год" in this pace */
export const yearly = (monthly: number) => monthly * 12;

/**
 * Whether `ym` had a plan: a budget or a category with an amount. Read as stored (not ensureMonthPlan): looking at a
 * past month must not create its plan.
 */
async function hasMonthPlan(ym: string): Promise<boolean> {
  const db = await getDb();
  return !!(await db.get(
    `SELECT 1 FROM plan_months WHERE ym = ? AND budget_minor IS NOT NULL
      UNION ALL SELECT 1 FROM plan_items WHERE ym = ? AND limit_minor > 0 LIMIT 1`,
    [ym, ym],
  ));
}

/** The month's operations without a category (spending): to sort out. */
async function uncategorizedIn(ym: string): Promise<number> {
  const { year, month } = parseYm(ym);
  const [from, to] = monthRange(year, month);
  const db = await getDb();
  return (
    (
      await db.get<{ n: number }>(
        `SELECT count(*) AS n FROM transactions WHERE occurred_at >= ? AND occurred_at < ? AND category_id IS NULL
      AND kind IN (${sqlList(EXPENSE_KINDS)})`,
        [from, to],
      )
    )?.n ?? 0
  );
}

/** The leftover goes to "Сбережения": as its "Итоги месяца" said (not closed yet: as going there). */
async function toSavingsIn(ym: string): Promise<boolean> {
  const db = await getDb();
  const r = await db.get<{ r: string | null }>(
    'SELECT rest_choice AS r FROM month_closes WHERE ym = ? AND closed_at IS NOT NULL',
    [ym],
  );
  return r?.r !== 'keep';
}

export async function monthReport(ym: string, currency: Currency): Promise<MonthReport> {
  const prevYm = previousYm(ym);
  // before getPlanBudget below, which creates the current month's plan
  const hasPlan = await hasMonthPlan(ym);
  const [{ budget, saved, stats }, previous, planBudget, conv, hasData, previousHasData] = await Promise.all([
    savedIn(ym, currency),
    savedIn(prevYm, currency),
    getPlanBudget(ym),
    planConverter(ym),
    hasDataIn(ym),
    hasDataIn(prevYm),
  ]);
  // the year's estimate: the average of this month and the ones before it that have a budget and data
  const months = await estimateMonths(
    { ym, saved: saved !== null && hasData ? saved : null, stats },
    { ym: prevYm, saved: previous.saved !== null && previousHasData ? previous.saved : null, stats: previous.stats },
    currency,
  );
  const cat = (c: (typeof stats.categories)[number]): ReportCategory => ({
    id: c.category_id,
    name: c.name,
    emoji: c.emoji,
    spent: c.spent_minor,
    limit: c.limit_minor ?? 0,
    type_name: c.type_name,
  });

  const overLimits = stats.categories
    .filter(isOver)
    .map(cat)
    .sort((a, b) => b.spent - b.limit - (a.spent - a.limit));
  const overLimitsTotal = overLimits.reduce((a, c) => a + c.spent - c.limit, 0);

  const share = planBudget ? (conv(unplannedOf(planBudget), planBudget.currency, currency) ?? 0) : 0;
  const locked = planBudget ? (conv(planBudget.locked_minor, planBudget.currency, currency) ?? 0) : 0;
  const outside = unplannedSpent(stats);
  // within 5% of the share: not an overspend either
  const unplannedOver = pastShare(outside, share);
  const unplannedOfSpending = stats.spent_minor > 0 ? outside / stats.spent_minor : 0;

  const uncategorizedCount = await uncategorizedIn(ym);

  const underPlan = stats.categories
    .filter(isUnder)
    .map(cat)
    .sort((a, b) => b.limit - b.spent - (a.limit - a.spent));

  const planFact = await savingsPlanFact(ym, currency);
  const impulse = await monthImpulse(ym, currency, stats.categories, (c) =>
    isOver(c) ? c.spent_minor - c.limit_minor! : 0,
  );
  // the funds' contributions: part of what is put aside, not of what the plan left
  const funds = planFact ? planFact.fundsPlanned : stats.funds.reduce((a, f) => a + f.contribution_minor, 0);

  return {
    ym,
    currency,
    hasPlan,
    budget,
    spent: stats.spent_minor,
    saved,
    planned: stats.planned_minor,
    income: await monthIncome(ym, currency),
    goalPct: planBudget?.locked_pct ?? (await lockedPctSetting()),
    previousSaved: hasData && previousHasData ? previous.saved : null,
    average: months.length
      ? {
          saved: months.reduce((a, m) => a + m.saved, 0) / months.length,
          months: months.map((m) => ({ ym: m.ym, saved: m.saved })),
        }
      : null,
    estimate: months.length
      ? months
      : [
          {
            ym,
            saved: saved ?? 0,
            bad: overLimitsTotal + unplannedOver,
            good: underPlan.reduce((a, c) => a + c.limit - c.spent, 0),
          },
        ],
    hasData,
    overLimits,
    overLimitsTotal,
    unplannedShare: share,
    unplannedSpent: outside,
    unplannedOver,
    couldSaveMore: overLimitsTotal + unplannedOver,
    unplannedOfSpending,
    review:
      outside > 0 &&
      (unplannedOfSpending > REVIEW_SHARE_OF_SPENDING || (share > 0 && outside > share * (1 + REVIEW_SHARE_EXCEEDED))),
    topUnplanned: stats.categories
      .filter((c) => c.limit_minor === null && c.category_id !== null && !c.deleted && c.spent_minor > 0)
      .slice(0, TOP_UNPLANNED)
      .map(cat),
    uncategorizedCount,
    savedInPlan: underPlan.reduce((a, c) => a + c.limit - c.spent, 0),
    underPlan,
    // without data for the month a payment may just not be in the app yet
    unpaid: hasData ? stats.categories.filter((c) => c.plan_kind === 'fixed' && c.spent_minor <= 0).map(cat) : [],
    // as its "Итоги месяца" said (not closed yet: as going there)
    toSavings: await toSavingsIn(ym),
    locked,
    lockedTouched: budget === null || locked <= 0 ? 0 : Math.max(0, stats.spent_minor - (budget - locked)),
    savedFrom:
      budget === null
        ? null
        : {
            locked,
            undistributed: budget - stats.planned_minor - share - locked - funds,
            plan: stats.categories
              .filter((c) => c.limit_minor !== null)
              .reduce((a, c) => a + c.limit_minor! - c.spent_minor, 0),
            unplanned: share - outside,
            funds,
          },
    planFact,
    impulse,
    savedIn:
      !planBudget || planBudget.currency === currency
        ? null
        : ((rate) => (rate === null ? null : { currency: planBudget.currency, rate: rate / 1000000 }))(
            conv(1000000, currency, planBudget.currency),
          ),
  };
}

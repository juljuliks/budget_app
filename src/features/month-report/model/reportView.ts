// What the month's report says, worked out from it: what to improve and what is good, their sums a year, the ⓘ texts.
import type { Currency } from '@/db/fx';
import { parseYm } from '@/db/plans';
import { AVERAGE_MONTHS, MonthReport, yearly } from '@/db/report';
import { monthTitle } from '@/shared/lib/dates';
import { formatWithCurrency } from '@/shared/lib/money';

export const reportTitle = (ym: string) => {
  const { year, month } = parseYm(ym);
  return monthTitle(year, month);
};

type Part = [string, number];

/**
 * «Отложено» of the month, as its report's hero says it: a month closed — what its «Итоги месяца» said was put aside;
 * otherwise budget − spending (below zero — the overspend). null — no budget.
 */
export const putAside = (r: Pick<MonthReport, 'saved' | 'planFact'>) =>
  r.saved === null || r.saved < 0 ? r.saved : (r.planFact?.fact ?? r.saved);

export function reportView(r: MonthReport, currency: Currency) {
  const money = (v: number) => formatWithCurrency(Math.round(v), r.currency ?? currency);
  // a year is an estimate: whole units
  const perYear = (v: number) => formatWithCurrency(Math.round(yearly(v) / 100) * 100, r.currency ?? currency);
  // what was put aside against the month before; an overspend put nothing aside (not less than nothing)
  const put = putAside(r);
  const diff =
    put !== null && r.previousSaved !== null ? Math.round(Math.max(0, put) - Math.max(0, r.previousSaved)) : 0;
  const better = Math.max(0, diff);
  const worse = Math.max(0, -diff);
  // each block's amounts this month, its ⓘ lists them; the header — a year of them: their average over the latest months
  // with data × 12 (what goes past the plan again; "взято из отложенного", "меньше / больше, чем месяцем раньше" are
  // consequences, not counted; payments not paid may be just late — not counted either)
  const badParts = (
    [
      ['перерасход лимитов', r.overLimitsTotal],
      ['вне плана сверх доли', r.unplannedOver],
    ] as Part[]
  ).filter(([, v]) => v > 0);
  const goodParts = ([['сэкономлено в плане', r.savedInPlan]] as Part[]).filter(([, v]) => v > 0);
  const badMonth = badParts.reduce((a, [, v]) => a + v, 0);
  const goodMonth = goodParts.reduce((a, [, v]) => a + v, 0);
  const avg = (key: 'bad' | 'good') => r.estimate.reduce((a, m) => a + m[key], 0) / Math.max(1, r.estimate.length);
  const badAvg = avg('bad');
  const goodAvg = avg('good');
  /**
   * "Перерасход лимитов 150 ₾ + вне плана сверх доли 400 ₾ = 550 ₾ за месяц. В среднем за 3 мес. (октябрь 550 ₾,
   * сентябрь 300 ₾, август 400 ₾) — 417 ₾ в месяц; × 12 ≈ 5 000 ₾."
   */
  const yearInfo = (parts: Part[], key: 'bad' | 'good', sign: string, tail: string) => {
    const total = parts.reduce((a, [, v]) => a + v, 0);
    const list = parts.map(([l, v]) => `${l} ${money(v)}`).join(' + ');
    const month = `${list.charAt(0).toUpperCase()}${list.slice(1)}${parts.length > 1 ? ` = ${money(total)}` : ''} за месяц`;
    const m = r.estimate;
    const a = avg(key);
    const average =
      m.length > 1
        ? `. В среднем за ${m.length} мес. (${m.map((x) => `${reportTitle(x.ym).split(' ')[0].toLowerCase()} ${money(x[key])}`).join(', ')}) — ${formatWithCurrency(Math.round(a / 100) * 100, r.currency ?? currency)} в месяц; × 12 ≈ ${sign}${perYear(a)}`
        : `; × 12 ≈ ${sign}${perYear(a)}`;
    return `${month}${average}. ${tail}`;
  };
  // «Что можно улучшить»: the limits overspent and the spending outside the plan past its share in one story, with what
  // else kept money from being put aside; «Что уже хорошо»: what saved it — the spending outside the plan within its
  // share and the payments not paid there too
  const improve = badMonth > 0 || r.lockedTouched > 0 || r.uncategorizedCount > 0 || worse > 0;
  const within = r.unplannedSpent > 0 && r.unplannedOver === 0;
  const unpaid = r.unpaid.reduce((a, c) => a + c.limit, 0);
  const good =
    goodMonth > 0 ||
    better > 0 ||
    unpaid > 0 ||
    within ||
    (r.locked > 0 && r.lockedTouched === 0) ||
    (r.saved !== null && r.overLimits.length === 0);
  // what "вне плана" means here
  const unplannedInfo =
    `Вне плана — траты в категориях без суммы в плане и без категории (переводы тоже): ${money(r.unplannedSpent)}. ` +
    (r.unplannedShare > 0
      ? `На них выделена доля бюджета ${money(r.unplannedShare)}; `
      : 'Доли бюджета на них не выделено; ') +
    (r.unplannedSpent > r.unplannedShare
      ? `сверх неё — ${money(r.unplannedSpent - r.unplannedShare)}: эти деньги не отложились.`
      : `из неё осталось ${money(r.unplannedShare - r.unplannedSpent)}.`);
  /** The ⓘ of the year's estimate: the average of the latest months with data × 12. */
  const averageInfo = () => {
    const a = r.average!;
    const names = a.months.map((m) => `${reportTitle(m.ym).split(' ')[0].toLowerCase()} ${money(m.saved)}`).join(', ');
    const avg =
      a.months.length > 1
        ? `(${a.months.map((m) => money(m.saved)).join(' + ')}) / ${a.months.length} = ${money(a.saved)}`
        : money(a.saved);
    return (
      `Отложено в среднем за месяц: ${avg}; × 12 = ${perYear(a.saved)}.\n\nМесяцы: ${names}. Берутся до ${AVERAGE_MONTHS} последних ` +
      'месяцев с бюджетом и полными данными (операции с первой половины месяца): один удачный или неудачный месяц меньше качает оценку.'
    );
  };
  // «12% бюджета · цель 15%», «8% дохода»: what was put aside of them
  const ofBudget =
    put !== null && put > 0 && r.budget
      ? `${Math.round((put / r.budget) * 100)}% бюджета${r.goalPct !== null ? ` · цель ${r.goalPct}%` : ''}`
      : null;
  const ofIncome = put !== null && put > 0 && r.income > 0 ? `${Math.round((put / r.income) * 100)}% дохода` : null;
  // «Отложено» in the month's budget currency (the report's otherwise)
  const savedCurrency = r.savedIn?.currency ?? r.currency ?? currency;
  const inBudget = (v: number) => (r.savedIn ? v * r.savedIn.rate : v);
  const savedMoney = (v: number) => formatWithCurrency(Math.round(inBudget(v)), savedCurrency);
  const savedPerYear = (v: number) => formatWithCurrency(Math.round(yearly(inBudget(v)) / 100) * 100, savedCurrency);
  return {
    within,
    unpaid,
    ofBudget,
    ofIncome,
    savedMoney,
    savedPerYear,
    r,
    money,
    perYear,
    better,
    worse,
    badParts,
    goodParts,
    badMonth,
    goodMonth,
    badAvg,
    goodAvg,
    yearInfo,
    improve,
    good,
    unplannedInfo,
    averageInfo,
    plus: (v: number) => `+${money(v)}`,
    minus: (v: number) => `−${money(v)}`,
  };
}

export type ReportView = ReturnType<typeof reportView>;

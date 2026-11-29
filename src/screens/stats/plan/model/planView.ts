// The month's plan worked out from its data (the «План» tab and the plan changed from the stats): the budget's split as
// planned (planned / outside the plan / savings or free), what the month before sent, the items by type. The stats'
// «Сбережения» take what the overspend took of the savings from here too (`less`). No React.
import type { Currency } from '@/db/fx';
import { currentYm, PlanBudget, PlanItem, unplannedOf } from '@/db/plans';
import { daysInMonth } from '@/shared/lib/dateRange';
import { RHYTHM_DAYS } from '@/shared/lib/dates';
import { formatPercent } from '@/shared/lib/format';
import { formatWithCurrency } from '@/shared/lib/money';
import { NO_SECTION, PER_PERIOD, SPENDING_PATTERN } from '@/shared/lib/strings';
import { Amounts, budgetParts, genOf, inBudgetOf, systemGroupsOf } from './planParts';
import type { SpentBy } from './usePlanData';
import { savingsLess } from './savingsLess';

export type { SystemRow, Tone } from './planParts';
type Timing = 'past' | 'current' | 'future';

/** "лимит ≈ 46 ₾ в неделю": a flexible item's plan per its spending pattern (the month's plan / days in the month × days). */
export function normText(item: PlanItem, ym: string, currency: Currency): string {
  const amount = item.converted_minor ?? 0;
  if (!amount) return '';
  if (item.norm_period === 'month') return SPENDING_PATTERN.month.title.toLowerCase();
  const per = (amount / daysInMonth(ym)) * RHYTHM_DAYS[item.norm_period];
  return `лимит ≈ ${formatWithCurrency(Math.round(per), currency)} ${PER_PERIOD[item.norm_period]}`;
}

/** Share of the amount to distribute, "35%"; "<1%" for tiny non-zero amounts. */
export function percentOf(part: number, whole: number): string {
  return part > 0 && whole > 0 ? formatPercent(part, whole) : '';
}

/**
 * Plan items in sections by category type (listPlan returns them in type order); untyped last. Totals converted. In a
 * section, those charged in a later month only (0 this month, "30 ₾ в ноябре") go last.
 */
export function groupByType(items: PlanItem[]): Array<{ title: string; planned: number; items: PlanItem[] }> {
  const groups: Array<{ title: string; planned: number; items: PlanItem[] }> = [];
  for (const item of items) {
    const title = item.type_name ?? NO_SECTION;
    let g = groups[groups.length - 1];
    if (!g || g.title !== title) {
      g = { title, planned: 0, items: [] };
      groups.push(g);
    }
    g.items.push(item);
    g.planned += item.converted_minor ?? 0;
  }
  for (const g of groups)
    g.items = [...g.items.filter((i) => !i.subs?.upcoming), ...g.items.filter((i) => i.subs?.upcoming)];
  return groups;
}

type Data = {
  ym: string;
  currency: Currency;
  items: PlanItem[];
  budget: PlanBudget | null;
  toShown: (minor: number, from: Currency) => number | null;
  fromShown: (minor: number, to: Currency) => number | null;
  income: number;
  /** what came in a month on average over the 6 before; null — nothing */
  avgIncome?: number | null;
  unplannedSpentMinor: number;
  spentBy: SpentBy;
  hidden: boolean;
};

/** A category's spending less what it saved up for its repeating payments: as its row in the plan, the charges only. */
function withoutSaving(spentBy: SpentBy, saving: PlanItem[]): SpentBy {
  const byCategory = new Map(spentBy.byCategory);
  for (const i of saving) byCategory.set(i.category_id, (byCategory.get(i.category_id) ?? 0) - i.subs!.saving_minor);
  return { ...spentBy, byCategory };
}

export function planView({
  ym,
  currency,
  items: all,
  budget,
  toShown,
  fromShown,
  income,
  avgIncome,
  unplannedSpentMinor,
  spentBy,
  hidden,
}: Data) {
  const money = (minor: number) => formatWithCurrency(minor, currency);
  // the funds' contributions apart: in "Сбережения" (its section and its column)
  const funds = all.filter((i) => i.kind === 'fund');
  // what a category saves up for its repeating payments goes to "Сбережения" (as a fund's contribution): its row in its
  // section is the month's charges only
  const saving = all.filter((i) => i.kind !== 'fund' && !!i.subs?.saving_minor && i.converted_minor !== null);
  const items = all
    .filter((i) => i.kind !== 'fund')
    .map((i) => (saving.includes(i) ? { ...i, converted_minor: i.converted_minor! - i.subs!.saving_minor } : i));
  // the categories with repeating payments stay in their sections (🔁 in the pin's place)
  const recurring = items.filter((i) => i.recurring);
  const total = items.reduce((sum, i) => sum + (i.converted_minor ?? 0), 0);
  // set aside in the plan: the funds' and the repeating payments' contributions
  const fundsTotal =
    funds.reduce((sum, i) => sum + (i.converted_minor ?? 0), 0) +
    saving.reduce((sum, i) => sum + i.subs!.saving_minor, 0);
  // the amount to distribute in the screen's currency (its own one if there's no rate), with the leftover the month before
  // moved in; what it owed is a part of it
  const inShown = (minor: number) => (budget ? (toShown(minor, budget.currency) ?? minor) : minor);
  const carry = budget?.carry ?? null;
  const debt = carry ? inShown(carry.debt_minor) : 0;
  const plus = carry ? inShown(carry.plus_minor) : 0;
  const ownBudget = budget === null ? null : inShown(budget.amount_minor);
  const shownBudget = ownBudget === null ? null : ownBudget + plus;
  // the share set aside for spending outside the plan, then what nothing claims yet
  const unplanned =
    shownBudget === null || !budget ? 0 : (toShown(unplannedOf(budget), budget.currency) ?? unplannedOf(budget));
  // locked for savings right away (🔒), in the screen's currency
  const lockedOwn =
    !budget || !budget.locked_minor ? 0 : (toShown(budget.locked_minor, budget.currency) ?? budget.locked_minor);
  const locked = lockedOwn;
  const free = shownBudget === null ? null : shownBudget - total - fundsTotal - unplanned - lockedOwn - debt;
  const timing: Timing = ym < currentYm() ? 'past' : ym === currentYm() ? 'current' : 'future';
  const pct = (v: number) => (shownBudget ? percentOf(v, shownBudget) || '0%' : '');

  // each category's spending (a category saving up for its payments: the charges only)
  const spent = withoutSaving(spentBy, saving).byCategory;
  // this month, for the stats' «Сбережения»: what the overspend already took of the savings (💰 first, then 🔒, then the
  // funds' contributions)
  const less =
    timing === 'current' && shownBudget !== null
      ? savingsLess({
          items: [...items, ...funds],
          spentBy: { ...spentBy, byCategory: spent },
          unplanned,
          unplannedSpent: unplannedSpentMinor,
          free: free ?? 0,
          locked,
          funds: funds.map((i) => ({
            category_id: i.category_id,
            value: i.converted_minor ?? 0,
            due: i.fund?.due ?? '',
          })),
        })
      : null;

  const savingsPlanned = Math.max(0, free ?? 0) + locked + fundsTotal;
  const amounts: Amounts = {
    ym,
    currency,
    money,
    budget,
    toShown,
    fromShown,
    inShown,
    funds,
    saving,
    total,
    fundsTotal,
    debt,
    plus,
    shownBudget,
    unplanned,
    locked,
    free,
    savingsPlanned,
    pct,
  };
  const inBudget = inBudgetOf(amounts);

  const budgetHint =
    [
      total + fundsTotal > 0 ? `Уже запланировано: ${money(total + fundsTotal)}` : '',
      // "Пополнение счёта" and the transfers more came back for (src/db/plans.ts monthIncome)
      income > 0 ? `Пришло за месяц: ${money(income)}` : '',
      avgIncome ? `В среднем за 6 мес приходило ${money(avgIncome)}` : '',
    ]
      .filter(Boolean)
      .join('\n') || 'Сколько денег на месяц, например зарплата. План не сможет его превысить.';

  // under the budget: the leftover moved in on top of its own amount
  const budgetSub =
    carry && plus > 0 && ownBudget !== null ? `${money(ownBudget)} + ${money(plus)} из ${genOf(carry.from_ym)}` : null;

  // what the budget sheet's parts (🔒, the share outside the plan) can't take, in the screen's currency: the plan, the
  // funds, what the month before owes, less the leftover it moved in (that one is room)
  const claimed = total + fundsTotal + debt - plus;

  return {
    ym,
    currency,
    money,
    hidden,
    ...inBudget,
    total,
    fundsTotal,
    funds,
    saving,
    recurring,
    shownBudget,
    budgetSub,
    claimed,
    unplanned,
    locked,
    free,
    timing,
    parts: budgetParts(amounts),
    less,
    savingsPlanned,
    systemGroups: systemGroupsOf(amounts, inBudget),
    budgetHint,
    groups: groupByType(items),
  };
}

export type PlanView = ReturnType<typeof planView>;

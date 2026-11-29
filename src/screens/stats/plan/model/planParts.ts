// The plan's parts worked out from its amounts (planView): the budget's bar, the amounts in the budget's currency, the
// system sections (what the month before sent, «Сбережения», «Вне плана»). No React.
import type { Currency } from '@/db/fx';
import { asCurrency, PlanBudget, PlanItem } from '@/db/plans';
import { MONTHS_GEN } from '@/shared/lib/dates';
import { formatWithCurrency } from '@/shared/lib/money';
import { chart } from '@/shared/theme/theme';
import { RING_DEBT, RING_SAVINGS, RING_UNPLANNED } from '../parts/palette';

/** how a part's amount is colored: over the budget, savings, locked, free */
export type Tone = 'over' | 'savings' | 'locked' | 'free';
export type BudgetPart = {
  key: string;
  label: string;
  value: number;
  color: string;
  note: string;
  tone?: Tone;
  noteTone?: Tone;
};
/**
 * `carry`: what the month before sent (a tap: "Покрыть иначе?" / "Куда остаток?"); a moved leftover with its "+", no share.
 * `inBudget`: it in the budget's currency (the one 🔒 is typed in) when the screen shows another
 * — "(300 ₾)" before it.
 */
export type SystemRow = {
  key: string;
  name: string;
  note: string;
  value: number;
  tone?: Tone;
  carry?: 'debt' | 'plus';
  inBudget?: number;
};
export type SystemGroup = {
  title: string;
  rows: SystemRow[];
  funds?: PlanItem[];
  saving?: PlanItem[];
  inBudget?: number;
};
/** "сентября" of a month key */
export const genOf = (ym: string) => MONTHS_GEN[Number(ym.slice(5)) - 1];

/** The plan's amounts in the screen's currency, as planView works them out. */
export type Amounts = {
  ym: string;
  currency: Currency;
  money: (minor: number) => string;
  budget: PlanBudget | null;
  toShown: (minor: number, from: Currency) => number | null;
  fromShown: (minor: number, to: Currency) => number | null;
  inShown: (minor: number) => number;
  funds: PlanItem[];
  saving: PlanItem[];
  total: number;
  fundsTotal: number;
  debt: number;
  plus: number;
  shownBudget: number | null;
  unplanned: number;
  locked: number;
  free: number | null;
  savingsPlanned: number;
  pct: (v: number) => string;
};

/** The bar's parts, left to right; what the budget leaves is shown in "Сбережения" with the funds' contributions. */
export function budgetParts(a: Amounts): BudgetPart[] {
  const { shownBudget, debt, total, unplanned, savingsPlanned, free, pct } = a;
  const carry = a.budget?.carry ?? null;
  if (!shownBudget) return [];
  return [
    // owed by the month before: first, red
    ...(carry && debt > 0
      ? [
          {
            key: 'debt',
            label: `Перерасход ${genOf(carry.from_ym)}`,
            value: debt,
            color: RING_DEBT,
            note: pct(debt),
            tone: 'over' as const,
          },
        ]
      : []),
    { key: 'planned', label: 'План', value: total, color: chart.meterFill, note: pct(total) },
    // the plan shows what is set aside, not what is left of it (that's the stats' job)
    { key: 'unplanned', label: 'Вне плана', value: unplanned, color: RING_UNPLANNED, note: pct(unplanned) },
    // the locked part and the leftover together: one savings column, as planned; what it's made of (🔒 + 💰) is in the
    // section below
    {
      key: 'free',
      label: 'Сбережения',
      value: savingsPlanned,
      color: RING_SAVINGS,
      note: pct(savingsPlanned),
      tone: 'savings',
    },
    // what came over to the month (the limits, the regular payments) is more than its budget: nothing cut, said — no part of the bar
    ...(free !== null && free < 0
      ? [{ key: 'over', label: 'Больше бюджета', value: free, color: RING_DEBT, note: '', tone: 'over' as const }]
      : []),
  ];
}

/** Amounts in the budget's currency when the screen shows another (null — the same one, or no rate). */
export function inBudgetOf({ budget, currency, fromShown }: Amounts) {
  // "(300 ₾)": an amount in the budget's currency, when the screen shows another; null — the same one
  const budgetMoney =
    budget && budget.currency !== currency
      ? (minor: number) => `(${formatWithCurrency(minor, budget.currency)})`
      : null;
  return {
    budgetMoney,
    // a fund's contribution in it: its own amount if it's in it, else converted (null — no rate)
    fundInBudget: (i: PlanItem): number | null => {
      if (!budgetMoney || !budget) return null;
      if (i.currency === budget.currency) return i.limit_minor;
      return i.converted_minor === null ? null : fromShown(i.converted_minor, budget.currency);
    },
    // the legend's "(2 000 $)": an amount of the screen's currency in the budget's (null — the same one, or no rate)
    legendInBudget: (shown: number): string | null => {
      if (!budgetMoney || !budget) return null;
      const minor = fromShown(shown, budget.currency);
      return minor === null ? null : budgetMoney(minor);
    },
    // a category's contributions to its repeating payments in it
    savingInBudget: (i: PlanItem): number | null =>
      !budgetMoney || !budget ? null : fromShown(i.subs?.saving_minor ?? 0, budget.currency),
  };
}

type InBudget = ReturnType<typeof inBudgetOf>;

/** "Перенос из сентября": its overspend taken off this budget, its leftover added to it. */
function carryGroup({ ym, budget, debt, plus }: Amounts): SystemGroup | null {
  const carry = budget?.carry;
  if (!carry) return null;
  const from = genOf(carry.from_ym);
  return {
    title: `Перенос из ${from}`,
    rows: [
      ...(debt > 0
        ? [
            {
              key: 'debt',
              name: `⚠️ Перерасход ${from}`,
              note: `вычтен из бюджета ${genOf(ym)}`,
              value: debt,
              tone: 'over' as const,
              carry: 'debt' as const,
            },
          ]
        : []),
      ...(plus > 0
        ? [
            {
              key: 'plus',
              name: `➕ Остаток ${from}`,
              note: `добавлен к бюджету ${genOf(ym)}`,
              value: plus,
              tone: 'free' as const,
              carry: 'plus' as const,
            },
          ]
        : []),
    ],
  };
}

/** 🔒 locked right away (what the funds took of it said) and 💰 what the plan leaves. */
function savingsRows(a: Amounts): SystemRow[] {
  const { budget, currency, funds, toShown, fromShown, money, locked, free } = a;
  // what the funds' contributions took of 🔒, in the screen's currency
  const lockedToFunds = !budget
    ? 0
    : funds.reduce(
        (sum, i) =>
          sum +
          (i.fund?.fit?.taken
            ? (toShown(i.fund.fit.taken, asCurrency(i.fund.fit.taken_currency ?? budget.currency)) ?? 0)
            : 0),
        0,
      );
  // a savings amount in the budget's currency, if the screen shows another (none without a rate)
  const inBudget = (shown: number, own?: number) => {
    if (!budget || budget.currency === currency) return {};
    const minor = own ?? fromShown(shown, budget.currency);
    return minor === null ? {} : { inBudget: minor };
  };
  return [
    ...(locked > 0
      ? [
          {
            key: 'locked',
            name: '🔒 Отложено сразу',
            tone: 'locked' as const,
            value: locked,
            ...inBudget(locked, budget!.locked_minor),
            // an amount of its own gave way to the funds' contributions (they come first): by how much
            note:
              lockedToFunds > 0
                ? `заблокировано в начале месяца · копилкам −${money(lockedToFunds)}`
                : 'заблокировано в начале месяца',
          },
        ]
      : []),
    // none — not shown
    ...((free ?? 0) > 0
      ? [
          {
            key: 'floating',
            name: '💰 Сэкономлено',
            tone: 'savings' as const,
            value: free!,
            ...inBudget(free!),
            note: 'не запланировано — решите в итогах месяца',
          },
        ]
      : []),
  ];
}

/** The plan's system sections: what the month before sent, savings (🔒, the funds, 💰), the share outside the plan. */
export function systemGroupsOf(a: Amounts, b: InBudget): SystemGroup[] {
  const { budget, funds, saving, shownBudget, unplanned, money, inShown } = a;
  const groups: SystemGroup[] = [];
  const carry = shownBudget ? carryGroup(a) : null;
  if (carry) groups.push(carry);
  if (!shownBudget) {
    if (funds.length || saving.length) groups.push({ title: 'Сбережения', rows: [], funds, saving });
    return groups;
  }
  const rows = savingsRows(a);
  if (rows.length || funds.length || saving.length) {
    // the section's total in the budget's currency: its rows', funds' and contributions' (any without a rate — none)
    const amounts = [
      ...rows.map((r) => r.inBudget ?? null),
      ...funds.map(b.fundInBudget),
      ...saving.map(b.savingInBudget),
    ];
    const inBudgetTotal =
      b.budgetMoney && amounts.every((m) => m !== null) ? amounts.reduce<number>((s, m) => s + m, 0) : undefined;
    groups.push({ title: 'Сбережения', rows, funds, saving, inBudget: inBudgetTotal });
  }
  // the share set aside only: the spending against it is in the stats
  if (unplanned > 0) {
    groups.push({
      title: 'Вне плана',
      rows: [
        {
          key: 'unplanned',
          name: '🎲 Траты вне плана',
          value: unplanned,
          // what a cut of the plan covered this month ("Покрыть перерасход")
          note: budget?.unplanned_cover_minor
            ? `категории без плана и без категории · из плана +${money(inShown(budget.unplanned_cover_minor))}`
            : 'категории без плана и без категории',
        },
      ],
    });
  }
  return groups;
}

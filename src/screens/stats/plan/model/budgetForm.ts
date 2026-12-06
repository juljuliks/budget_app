import type { Currency } from '@/db/fx';
import type { LockedSetting, PlanBudget } from '@/db/plans';
import { draftOfSetting, LockedMode, parsePct } from '@/shared/lib/lockedInput';
import { parseAmountOrZero, toInputValue } from '@/shared/lib/money';

/**
 * The budget sheet: the amount and its currency, «🔒 Отложить сразу» of this month (a % or an amount; the settings' % —
 * for the new months), the share outside the plan (where the leftover goes — «Итоги месяца»).
 */
export type BudgetForm = {
  value: string;
  currency: Currency;
  unplanned: string;
  lockedMode: LockedMode;
  locked: string;
};

/** the slider's stops, % of the budget */
export const SHARE_STOPS = [0, 10, 20, 30, 40, 50];

/** The sheet opened: this month's % or amount of its own; a month without a budget yet — the settings' %. */
export function lockedStart(
  budget: PlanBudget | null,
  setting: LockedSetting,
): Pick<BudgetForm, 'lockedMode' | 'locked'> {
  if (budget?.locked_pct != null) return { lockedMode: 'pct', locked: String(budget.locked_pct) };
  if (budget && budget.locked_minor > 0) return { lockedMode: 'amount', locked: toInputValue(budget.locked_minor) };
  const d = budget ? { mode: 'pct' as const, text: '' } : draftOfSetting(setting);
  return { lockedMode: d.mode, locked: d.text };
}

/**
 * «🔒 Отложить сразу» of what is typed: a % of the amount less what was taken from it this month (the plan, the funds);
 * an amount — exactly it; nothing typed — not set.
 */
export type LockedOfForm =
  | { kind: 'pct'; pct: number; full: number; taken: number; funds: boolean; locked: number }
  | { kind: 'amount'; locked: number }
  | { kind: 'none'; locked: 0 };

export function lockedOfForm(budget: PlanBudget | null, mode: LockedMode, text: string, amount: number): LockedOfForm {
  if (mode === 'amount') {
    const v = parseAmountOrZero(text);
    return v === null || (v === 0 && !text.trim()) ? { kind: 'none', locked: 0 } : { kind: 'amount', locked: v };
  }
  const pct = parsePct(text);
  if (pct === null) return { kind: 'none', locked: 0 };
  const full = Math.round((amount * pct) / 100);
  // what was taken, as far as the new % has it (0% — nothing taken, nothing locked)
  const taken = Math.min(budget?.locked_taken_minor ?? 0, full);
  return {
    kind: 'pct',
    pct,
    full,
    taken,
    funds: !!budget && budget.locked_funds_minor >= taken,
    locked: Math.max(0, full - taken),
  };
}

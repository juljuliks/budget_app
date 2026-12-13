// The plan sheet's "Сохранить": a limit, a one-off payment, a fund, a regular payment
// within the month, or the amount by hand of a category with regular payments; past what is free — 🔒 asked.
import { Currency } from '@/db/fx';
import { isMonthly, Period, rarerThanMonthly } from '@/domain/period';
import { CategoryPlanKind, currentYm, fundsToCut, NormPeriod, OverBudgetError, PlanKind } from '@/db/plans';
import { addMonths } from '@/db/recurring';
import { AMOUNT_HINT, SAVE_FAILED } from '@/shared/lib/strings';
import { parseAmountOrZero } from '@/shared/lib/money';
import { toast, toastFailure } from '@/shared/ui/toast';
import { keepItemRepeat, savePlanAmount, saveRegular } from '../model/commands';
import { turnOffRecurring } from './turnOffRecurring';
import { askTakeLocked, tookText } from './askTakeLocked';
import { offerCover } from './coverUnplanned';
import { savedText } from './sheetOptions';
import type { RegularEvery } from './RegularFields';
import type { SavingChoice } from '../model/usePaymentSaving';
import { submitCategoryPayment } from './submitCategoryPayment';
import { dateNeeded, UNTIL_BEFORE } from './sheetOptions';
import type { PlanAmountTarget } from './PlanAmountModal';

type PlanSheetValues = {
  kind: PlanKind;
  currency: Currency;
  norm: NormPeriod;
  pinned: boolean;
  until: string | null;
  every: RegularEvery;
  weekdays: number;
  /** the days marked in the month's calendar (null — by the schedule) */
  days?: number | null;
  period: Period;
  next: string | null;
  /** a one-off payment's day in the month (optional) */
  due?: string | null;
  /** "Откладывать каждый месяц?" of a regular payment rarer than monthly; `startBad` — "Уже отложено" not an amount */
  saving?: (SavingChoice & { startBad: boolean }) | null;
};

type Args = {
  ym: string;
  target: PlanAmountTarget;
  text: string;
  v: PlanSheetValues;
  adding: boolean;
  /** what 🔒 has, in the budget's currency; what is free (for the error) */
  locked: number;
  free: { minor: number; currency: Currency } | null;
  onSaved: () => void;
  onClose: () => void;
};

/** An error to show, null — saved, false — asked over the sheet (it stays open). */
export async function submitPlanSheet({
  ym,
  target,
  text,
  v,
  adding,
  locked,
  free,
  onSaved,
  onClose,
}: Args): Promise<string | null | false> {
  const minor = parseAmountOrZero(text);
  if (minor === null) return AMOUNT_HINT;
  const k = v.kind;
  // a category with "Подписки": its amount by hand (until one of them has a day); else its own payment
  const byHand = k === 'subs' && !!target.by_merchant;
  const regular = k === 'subs' && !byHand && v.every !== 'month';
  const own = k === 'subs' && !byHand && v.every === 'month';
  if (regular && !minor) return 'Введите сумму за раз';
  if (regular && v.every === 'week' && !v.weekdays) return 'Выберите дни недели';
  if (own && !minor) return 'Введите сумму платежа';
  // monthly: the day is optional (none — the amount in each month's plan); picked in a coming month's plan — the same day
  // of this month (it repeats each month: this month keeps its charge)
  const months = (d: string) =>
    (Number(d.slice(0, 4)) - Number(currentYm().slice(0, 4))) * 12 +
    Number(d.slice(5, 7)) -
    Number(currentYm().slice(5, 7));
  const due = own
    ? isMonthly(v.period) && v.next && months(v.next) > 0
      ? addMonths(v.next, -months(v.next))
      : v.next
    : null;
  if (own && !due && !isMonthly(v.period)) return dateNeeded();
  if (own && v.until && due && v.until < due) return UNTIL_BEFORE;
  if (own && v.saving?.startBad) return AMOUNT_HINT;
  // another kind (or a regular payment within the month) for a category with regular payments: they are turned off
  // first (asked if they saved something)
  const off = !!target.recurring && (k !== 'subs' || regular);
  if (off && !(await turnOffRecurring(target.category_id))) return false;
  // what it is: its category's kind from this month on (not a past month's, not a fund's)
  const repeat: CategoryPlanKind | null =
    byHand || k === 'fund' || ym < currentYm() ? null : k === 'limit' ? 'limit' : k === 'subs' ? 'regular' : 'oneoff';
  const saved = async (taken?: string) => {
    if (repeat)
      await keepItemRepeat(ym, target.category_id, repeat).catch(toastFailure('keep item repeat', SAVE_FAILED));
    toast(savedText(k, target.label, adding, off, taken));
    onSaved();
  };
  if (own)
    return submitCategoryPayment(
      ym,
      target,
      {
        amount_minor: minor,
        currency: v.currency,
        period: v.period,
        due,
        until: v.until,
        saving: rarerThanMonthly(v.period) ? v.saving : null,
      },
      adding,
      saved,
      onClose,
      free,
    );
  const write = async (takeLocked: boolean | 'all') => {
    if (regular) {
      return saveRegular(
        ym,
        target.category_id,
        { every: v.every as 'day' | 'week', weekdays: v.weekdays, unit_minor: minor, until: v.until },
        v.currency,
        takeLocked,
        v.days ?? null,
      );
    }
    // what a new month gets of it is its category's kind (a limit: this amount and «Как тратите»)
    await savePlanAmount(
      ym,
      target.category_id,
      minor,
      byHand ? 'fixed' : k,
      v.currency,
      v.norm,
      takeLocked,
      k === 'fixed' && !byHand ? (v.due ?? null) : undefined,
    );
  };
  try {
    await write(false);
  } catch (e) {
    if (!(e instanceof OverBudgetError)) throw e;
    const short = e.planned_minor - e.budget_minor;
    // what isn't free: from "🔒 Отложить сразу", then the funds' contributions of the month (the farthest first), past
    // them — over the budget; asked over the sheet, which stays open
    const funds = short > locked ? await fundsToCut(ym) : [];
    askTakeLocked({
      short,
      locked,
      funds,
      currency: e.currency,
      adding,
      onYes: (took) =>
        // past 🔒: all of it, the funds fitted anew (the plan's items come first)
        write(regular || took.funds > 0 || took.over > 0 ? 'all' : true)
          .then(() => saved(tookText(took, e.currency)))
          .then(onClose)
          .catch(toastFailure('save plan amount from savings', SAVE_FAILED)),
    });
    return false;
  }
  await saved();
  // a limit cut: what it frees may go to the spending outside the plan past its share
  if (k === 'limit' && !adding && v.currency === target.currency && minor < target.limit_minor) {
    offerCover(ym, target.limit_minor - minor, target.currency).catch(
      toastFailure('offer unplanned cover', SAVE_FAILED),
    );
  }
  return null;
}

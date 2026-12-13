// The plan's writes from its sheets: each one tells the screens (the stats, the reports) the data changed.
import {
  addUnplannedCover,
  categoryPlanKind,
  CategoryPlanKind,
  coverFromLimit,
  RegularItem,
  refreshFundItems,
  setItemDue,
  setPlanAmount,
  setCategoryPlanKind,
  setRegularItem,
  setUndatedAhead,
} from '@/db/plans';
import type { Currency } from '@/db/fx';
import type { Period } from '@/domain/period';
import type { NormPeriod, PlanKind } from '@/db/plans';
import { getCategory } from '@/db/categories';
import { categoryPayment, leaveRecurring, savePayment, startSaving, stopSaving, turnRecurring } from '@/db/recurring';
import type { SavingChoice } from './usePaymentSaving';
import { emitTransactionsChanged } from '@/domain/events';

/**
 * A category's amount in a month's plan (added to it if it wasn't there); throws OverBudgetError past the budget. A
 * one-off payment's day in the month: `due` (null — none; undefined — left as it is).
 */
export async function savePlanAmount(
  ym: string,
  categoryId: number,
  limitMinor: number,
  kind?: PlanKind,
  currency?: Currency,
  normPeriod?: NormPeriod,
  takeLocked: boolean | 'all' = false,
  due?: string | null,
) {
  await setPlanAmount(ym, categoryId, limitMinor, kind, currency, normPeriod, takeLocked);
  // past 🔒: the funds' contributions fitted to what is left (the farthest cut first)
  if (takeLocked === 'all') await refreshFundItems(ym);
  if (due !== undefined) await setItemDue(ym, categoryId, due);
  emitTransactionsChanged();
}

/**
 * «Каждый месяц» / «Не повторять» of an item saved: its category's kind from its month on (`kind`), if it isn't that yet
 * («Не выбрано» never set is the same as a one-off payment's).
 */
export async function keepItemRepeat(ym: string, categoryId: number, kind: CategoryPlanKind) {
  if (((await categoryPlanKind(categoryId)) ?? 'oneoff') === kind) return;
  await setCategoryPlanKind(categoryId, kind, ym);
  emitTransactionsChanged();
}

/**
 * "Покрыть перерасход": `minor` (the budget's currency) added to this month's share outside the plan, `limit` — a
 * limit's new amount it comes from (cut first); negative — "Отменить" (the share back first, then the limit).
 */
export async function coverUnplanned(ym: string, minor: number, limit?: { category_id: number; limit_minor: number }) {
  if (minor < 0) await addUnplannedCover(ym, minor);
  if (limit) await setPlanAmount(ym, limit.category_id, limit.limit_minor);
  if (minor > 0) await addUnplannedCover(ym, minor);
  emitTransactionsChanged();
}

/** "Покрыть из плана": up to `minor` off a limit onto the share (coverFromLimit); null — nothing left of it. */
export async function coverFromPlan(ym: string, categoryId: number, minor: number) {
  const r = await coverFromLimit(ym, categoryId, minor);
  emitTransactionsChanged();
  return r;
}

/** A regular payment within the month (every day, on weekdays); throws OverBudgetError past the budget. */
export async function saveRegular(
  ym: string,
  categoryId: number,
  r: RegularItem,
  currency: Currency,
  takeLocked: boolean | 'all' = false,
  days?: number | null,
) {
  await setRegularItem(ym, categoryId, r, currency, takeLocked, days);
  if (takeLocked === 'all') await refreshFundItems(ym);
  emitTransactionsChanged();
}

/**
 * A regular payment, monthly or rarer: the category's own payment (its charges are its days), its regular payments on;
 * rarer — saved up for from now ("Откладывать каждый месяц?") or not any more (what it had goes to this month's savings).
 */
export async function saveCategoryPayment(
  ym: string,
  categoryId: number,
  p: {
    amount_minor: number;
    currency: Currency;
    period: Period;
    due: string | null;
    until: string | null;
    saving?: SavingChoice | null;
  },
  takeLocked: boolean | 'all' = false,
) {
  // without a day: the amount by hand in the plan, each month (carried over with it); past the budget — OverBudgetError
  // before anything else is changed (asked: from 🔒, past it — all of it, the funds fitted anew)
  if (!p.due) {
    await setPlanAmount(ym, categoryId, p.amount_minor, 'fixed', p.currency, undefined, takeLocked);
    if (takeLocked === 'all') await refreshFundItems(ym);
    // the coming months' items counted from its charges (it had a day): by hand too, or they'd count none
    await setUndatedAhead(ym, categoryId, p.amount_minor, p.currency);
  }
  const c = await getCategory(categoryId);
  const own = await categoryPayment(categoryId);
  const { saving, ...payment } = p;
  const id = await savePayment(
    // a new one — from this plan's month on: not in the months before it
    { category_id: categoryId, merchant_key: null, name: c?.name ?? '', ...payment, since_ym: ym },
    own?.id,
  );
  const on = !!saving?.on && !!p.due;
  if (on && !saving.had) await startSaving(id, saving.start);
  if (!on && saving?.had) await stopSaving(id);
  emitTransactionsChanged();
}

/** The category's subscriptions in the plan again (its item counted from their charges). */
export async function resumeSubscriptions(categoryId: number): Promise<void> {
  await turnRecurring(categoryId, true);
  emitTransactionsChanged();
}

/** The category's repeating payments off (what they saved goes to this month's savings). */
export async function stopRecurring(categoryId: number): Promise<void> {
  await leaveRecurring(categoryId);
  emitTransactionsChanged();
}

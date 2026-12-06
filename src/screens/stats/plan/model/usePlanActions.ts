// The plan's changes from its screen: the month's budget, an item removed.
import type { UseFormReturn } from 'react-hook-form';
import { categoryLabel } from '@/db/categories';
import {
  itemRepeats,
  OverBudgetError,
  PlanItem,
  removePlanItem,
  restorePlanItem,
  restoreSchedule,
  setPlanBudget,
  skipPlanMonth,
  stopSchedule,
  unskipPlanMonth,
} from '@/db/plans';
import { removeRecurringFrom, restoreRecurring, savedInCategory } from '@/db/recurring';
import { emitTransactionsChanged } from '@/domain/events';
import { MONTHS_GEN } from '@/shared/lib/dates';
import { formatWithCurrency, parseAmountOrZero } from '@/shared/lib/money';
import { AMOUNT_HINT, SAVE_FAILED, UNDO } from '@/shared/lib/strings';
import { sheetAlert } from '@/shared/ui/sheetAlert';
import { toast, toastError, toastFailure } from '@/shared/ui/toast';
import { parsePct } from '@/shared/lib/lockedInput';
import { BudgetForm, SHARE_STOPS } from './budgetForm';

interface Repeating<T> {
  stop: () => Promise<T>;
  restore: (stopped: T) => Promise<unknown>;
  /** what the toast says was turned off */
  off: string;
  failed: string;
  restoreFailed: string;
}

/** Out of the plan with what repeats it turned off; "Отменить" in the toast turns it back on. */
async function removeRepeating<T>(item: PlanItem, r: Repeating<T>, load: () => void) {
  const label = categoryLabel(item);
  try {
    const stopped = await r.stop();
    emitTransactionsChanged();
    toast(`«${label}» убрана из плана, ${r.off}`, {
      label: UNDO,
      onPress: () => {
        r.restore(stopped)
          .then(() => {
            emitTransactionsChanged();
            toast(`«${label}» снова в плане`);
          })
          .catch(toastFailure(r.restoreFailed, 'Не удалось восстановить'));
      },
    });
  } catch (e) {
    console.error(r.failed, e);
    toastError(SAVE_FAILED);
  }
  load();
}

/** Out of this month's plan only («Только в этом месяце»): the next months keep it; "Отменить" puts it back. */
async function skipMonth(ym: string, item: PlanItem, load: () => void) {
  const label = categoryLabel(item);
  try {
    await skipPlanMonth(ym, item.category_id);
    emitTransactionsChanged();
    toast(`«${label}» убрана из плана ${MONTHS_GEN[Number(ym.slice(5)) - 1]}`, {
      label: UNDO,
      onPress: () => {
        unskipPlanMonth(ym, item.category_id)
          .then(() => {
            emitTransactionsChanged();
            toast(`«${label}» снова в плане`);
          })
          .catch(toastFailure('restore skipped plan item', 'Не удалось восстановить'));
      },
    });
  } catch (e) {
    console.error('skip plan month failed', e);
    toastError(SAVE_FAILED);
  }
  load();
}

/** Saves the amount to distribute (0 / empty = not set); returns an error to show in the dialog, or null. */
async function saveBudget(
  ym: string,
  load: () => void,
  text: string,
  form: UseFormReturn<BudgetForm>,
): Promise<string | null> {
  const minor = parseAmountOrZero(text);
  if (minor === null) return AMOUNT_HINT;
  const { unplanned: shareText, currency: cur } = form.getValues();
  const shareMinor = parseAmountOrZero(shareText ?? '');
  if (shareMinor === null) return AMOUNT_HINT;
  // a share right on a stop is kept as a % (it follows the budget), any other as the amount
  const pct = SHARE_STOPS.find((p) => Math.round((minor * p) / 100) === shareMinor);
  // «🔒 Отложить сразу» of this month: a % of the new amount or an amount of its own (nothing typed — as it was)
  const { lockedMode, locked: lockedText } = form.getValues();
  const lockedPct = lockedText?.trim() && lockedMode === 'pct' ? parsePct(lockedText) : undefined;
  if (lockedPct === null) return AMOUNT_HINT;
  const lockedMinor = lockedText?.trim() && lockedMode === 'amount' ? parseAmountOrZero(lockedText) : undefined;
  if (lockedMinor === null) return AMOUNT_HINT;
  try {
    await setPlanBudget(
      ym,
      minor === 0 ? null : minor,
      cur,
      pct ?? 0,
      undefined,
      lockedMinor,
      pct === undefined ? shareMinor : null,
      lockedPct,
    );
  } catch (e) {
    if (!(e instanceof OverBudgetError)) throw e;
    return (
      `По категориям уже запланировано ${formatWithCurrency(e.planned_minor, e.currency)} — ` +
      (e.budget_minor < minor
        ? 'вместе с отложенным и долей вне плана это больше бюджета.'
        : 'бюджет не может быть меньше.')
    );
  }
  toast(minor === 0 ? 'Бюджет месяца убран' : 'Бюджет месяца сохранён');
  load();
  return null;
}

export function usePlanActions(ym: string, load: () => void) {
  /** Removed, with "Отменить" in the toast: the item comes back as it was (its amount, 📌, how it is spent). */
  async function remove(item: PlanItem) {
    const label = categoryLabel(item);
    try {
      const row = await removePlanItem(ym, item.category_id);
      toast(
        `«${label}» убрана из плана`,
        row
          ? {
              label: UNDO,
              onPress: () => {
                restorePlanItem(row)
                  .then(() => {
                    toast(`«${label}» снова в плане`);
                    load();
                  })
                  .catch(toastFailure('restore plan item', 'Не удалось восстановить'));
              },
            }
          : undefined,
      );
    } catch (e) {
      console.error('remove plan item failed', e);
      toastError(SAVE_FAILED);
    }
    load();
  }

  /** A category with repeating payments: out of this month's plan and the next ones', its payments off. */
  const removeRecurring = (item: PlanItem) =>
    removeRepeating(
      item,
      {
        stop: () => removeRecurringFrom(ym, item.category_id),
        restore: restoreRecurring,
        off: 'регулярные платежи выключены',
        failed: 'remove recurring item failed',
        restoreFailed: 'restore recurring item',
      },
      load,
    );

  /** A regular payment within the month: its schedule off, gone from this month's plan and the next ones'. */
  const removeSchedule = (item: PlanItem) =>
    removeRepeating(
      item,
      {
        stop: () => stopSchedule(ym, item.category_id),
        restore: restoreSchedule,
        off: 'регулярный платёж выключен',
        failed: 'stop schedule failed',
        restoreFailed: 'restore schedule',
      },
      load,
    );

  // what goes on into the next months (a limit, a regular payment) is asked: this month only, or for good — a regular
  // payment then turned off (one with repeating payments: they'd count it again next month), gone from the next months
  async function removeItem(item: PlanItem) {
    if (!(await itemRepeats(ym, item.category_id).catch(() => false))) return remove(item);
    const regular = !!item.recurring || !!item.every;
    const saved = item.recurring ? await savedInCategory(item.category_id).catch(() => []) : [];
    const kept = saved.length
      ? ` На платежи уже отложено: ${saved.map((x) => `${x.name} — ${formatWithCurrency(x.minor, x.currency)}`).join(', ')} — это уйдёт в сбережения месяца.`
      : '';
    const forGood = item.recurring
      ? () => removeRecurring(item)
      : item.every
        ? () => removeSchedule(item)
        : () => remove(item);
    sheetAlert(
      `Убрать «${categoryLabel(item)}» из плана?`,
      regular
        ? `Это регулярный платёж. «Совсем» — он выключится и пропадёт из плана с ${MONTHS_GEN[Number(ym.slice(5)) - 1]}; операции не изменятся.${kept}`
        : `${item.kind === 'limit' ? 'Лимит' : 'Платёж'} переходит в следующие месяцы. «Совсем» — его не будет и в них.`,
      [
        { text: 'Только в этом месяце', onPress: () => skipMonth(ym, item, load) },
        { text: regular ? 'Совсем — выключить платёж' : 'Совсем', style: 'destructive', onPress: forGood },
        { text: 'Отмена', style: 'cancel' },
      ],
    );
  }

  return {
    saveBudget: (text: string, form: UseFormReturn<BudgetForm>) => saveBudget(ym, load, text, form),
    removeItem,
  };
}

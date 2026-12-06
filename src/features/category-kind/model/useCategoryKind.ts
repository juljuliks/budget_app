// «В плане» on a category's page: the kind picked, what the page's bottom button does for it, the fund's sheet open.
import { SAVE_FAILED } from '@/shared/lib/strings';
import { toastFailure } from '@/shared/ui/toast';
import { useEffect, useRef, useState } from 'react';
import type { CategoryPlanKind } from '@/db/plans';
import { choiceOf, KindChoice, kindOf, SETUP } from '../texts';
import { keepLastAmount, leaveRegular, saveCategoryKind } from './commands';
import { useKindData } from './useKindData';
import { amountTargetOf } from './amountTarget';
import type { Currency } from '@/db/fx';
import type { PlanAmountTarget } from '@/entities/plan';

type Deps = {
  /** a fund's category given another kind: "Выключить копилку?" — `done` once it is off */
  fundOff: (label: string, done: () => void) => void;
  /** leaves the page for the categories (its fields unchanged) */
  close: () => void;
  /** the screen's currency: a category new in the plan starts in it */
  shown: Currency;
};

const stay = () => {};

/**
 * Another kind picked: «Каждый месяц» or «Не выбрано» — «Сохранить» saves it (and the page's fields); «Копилка» —
 * «Настроить» opens its sheet, saved there (then the page's fields). What the kind left had is turned off once the new
 * one is saved: the fund (asked), the regular payments (asked if they saved something). «Каждый месяц» saved with no
 * amount to keep (this month's or the latest month's: keepLastAmount) — the plan's sheet of this month at once, how it
 * repeats asked there: saved or "‹ Назад" — the page's fields saved and it leaves for the categories.
 */
export function useCategoryKind(categoryId: number, deps: Deps) {
  const data = useKindData(categoryId);
  const savedKind = data?.category.plan_kind ?? null;
  const saved = choiceOf(savedKind);
  const [picked, setPicked] = useState<KindChoice>(saved);
  useEffect(() => {
    setPicked(saved);
  }, [saved]);
  const [setup, setSetup] = useState<'fund' | null>(null);
  // the page's save (its fields changed), for after the fund's sheet or the plan's
  const after = useRef<(() => void) | null>(null);
  const [amount, setAmount] = useState<PlanAmountTarget | null>(null);
  const showAmount = (save: (() => void) | null) => {
    after.current = save;
    amountTargetOf(categoryId, data?.label ?? '', deps.shown)
      .then((t) => (t ? setAmount(t) : save?.()))
      .catch((e) => {
        console.error('open plan amount failed', e);
        save?.();
      });
  };
  const openAmount = (save: (() => void) | null) =>
    keepLastAmount(categoryId)
      .then((kept) => (kept ? save?.() : showAmount(save)))
      .catch(toastFailure('keepLastAmount', SAVE_FAILED));

  const leave = (to: CategoryPlanKind, next: () => void) => {
    if (!data || savedKind === to) next();
    else if (savedKind === 'fund') deps.fundOff(data.label, next);
    else if (savedKind === 'regular' && to !== 'limit')
      leaveRegular(categoryId, !!data.category.recurring)
        .then((ok) => ok && next())
        .catch(toastFailure('leaveRegular', SAVE_FAILED));
    else next();
  };

  const changed = !!data && picked !== saved;
  const submit = !changed
    ? undefined
    : picked === 'fund'
      ? {
          title: SETUP,
          onPress: (save: (() => void) | null) => {
            after.current = save;
            setSetup('fund');
          },
        }
      : {
          title: 'Сохранить',
          onPress: (save: (() => void) | null) =>
            leave(kindOf(picked), () => {
              saveCategoryKind(categoryId, kindOf(picked), data.label)
                .then((ok) => ok && (picked === 'monthly' ? openAmount(save) : save?.()))
                .catch(toastFailure('saveCategoryKind', SAVE_FAILED));
            }),
        };

  return {
    data,
    picked,
    pick: setPicked,
    submit,
    setup,
    /** «Изменить» of the kind set: the fund's sheet again, the plan's sheet of this month — staying on the page */
    edit: () => {
      if (saved === 'fund') {
        after.current = stay;
        setSetup('fund');
      } else if (saved === 'monthly') showAmount(stay);
    },
    closeSetup: () => setSetup(null),
    /** the fund saved: the kind it left off, then the page's fields */
    setupSaved: () => {
      const save = after.current;
      setSetup(null);
      leave('fund', () => save?.());
    },
    amount,
    /** the plan's sheet saved or "‹ Назад": the page's fields saved and it leaves (or stays: «Изменить») */
    amountDone: () => {
      const save = after.current;
      setAmount(null);
      if (save) save();
      else deps.close();
    },
    closeAmount: () => setAmount(null),
  };
}

export type CategoryKind = ReturnType<typeof useCategoryKind>;

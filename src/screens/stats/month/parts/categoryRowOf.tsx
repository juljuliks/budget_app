// A category's row of the month («Траты»): its numbers, what is said under it, «＋ в план» and its long press's menu.
import React from 'react';
import { categoryLabel } from '@/db/categories';
import { CategoryStat, getPlanItemBasics, MonthStats, spentOf } from '@/db/plans';
import { monthDays } from '@/shared/lib/dateRange';
import { LOAD_FAILED } from '@/shared/lib/strings';
import { openCategory, openCategoryTrend, useOpenCategoryTransactions } from '@/shared/navigation/navigation';
import { toastFailure } from '@/shared/ui/toast';
import type { useMonthData } from '../model/useMonthData';
import CategoryRow from './CategoryRow';
import type { SubsOpen } from './MonthSheets';
import { categoryActions } from './rowActions';
import type { PlanSheets } from './usePlanSheets';

type Month = {
  stats: MonthStats;
  ym: string;
  /** the current month: where an even pace would be today */
  evenPace: number | undefined;
  dim: number;
  today: ReturnType<typeof useMonthData>['today'];
  usual: Map<number, string>;
  plan: PlanSheets;
  openTransactions: ReturnType<typeof useOpenCategoryTransactions>;
  openSubs: (s: SubsOpen) => void;
};

/** «План» of the row's menu: its amount, the subscriptions' list, or a new item with what was spent. */
async function openPlanEdit(c: CategoryStat, { stats, ym, plan, openSubs }: Month) {
  if (!c.category_id || c.deleted) return;
  const item = await getPlanItemBasics(ym, c.category_id);
  // the subscriptions' category with its payments on (0 this month too): their list, as the plan's row was
  if (item?.by_merchant && item.recurring) {
    openSubs({ id: c.category_id, name: c.name, emoji: c.emoji });
    return;
  }
  if (item && c.limit_minor !== null) plan.openAmount({ category_id: c.category_id, label: categoryLabel(c), ...item });
  else
    plan.openAmount({
      category_id: c.category_id,
      label: categoryLabel(c),
      limit_minor: 0,
      currency: stats.currency,
      suggested_minor: spentOf(c) || undefined,
    });
}

export function categoryRowOf(m: Month) {
  const { stats, ym, today, usual, plan, openTransactions } = m;
  return function rowOf(c: CategoryStat, unplanned: boolean) {
    const id = c.category_id;
    return (
      <CategoryRow
        key={String(id)}
        stat={c}
        total={stats.spent_minor}
        currency={stats.currency}
        evenPace={m.evenPace}
        dim={m.dim}
        ym={ym}
        openTransactions={openTransactions}
        now={unplanned || id === null ? undefined : today?.byCategory.get(id)}
        monthToDate={unplanned || id === null ? 0 : (today?.monthToDate.get(id) ?? 0)}
        withType={unplanned}
        usual={id === null ? undefined : usual.get(id)}
        note={id === null ? undefined : plan.notes.get(id)}
        charges={id === null ? undefined : plan.charges.get(id)}
        onAddToPlan={
          id !== null && !unplanned && c.limit_minor === null && !c.deleted && spentOf(c) > 0
            ? () =>
                plan.openAmount({
                  category_id: id,
                  label: categoryLabel(c),
                  limit_minor: 0,
                  currency: stats.currency,
                  suggested_minor: c.spent_minor,
                })
            : undefined
        }
        actions={categoryActions(c, {
          spending: () => openTransactions(id, monthDays(ym)),
          plan: () => {
            openPlanEdit(c, m).catch(toastFailure('open plan edit', LOAD_FAILED));
          },
          trend: () => openCategoryTrend(id!),
          category: () => openCategory(id!),
        })}
      />
    );
  };
}

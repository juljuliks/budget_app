// «В плане» on a category's page: the category (its kind), what its kind is set to, re-read on any change.
import { useCallback, useEffect, useState } from 'react';
import { Category, getCategory, isSystemCategory, isTransferCategory } from '@/db/categories';
import { categorySchedule, getFund } from '@/db/plans';
import { categoryPayment } from '@/db/recurring';
import { onTransactionsChanged } from '@/domain/events';
import { useLatestRequest } from '@/shared/lib/useLatestRequest';
import { fundSummary, LIMIT_SUMMARY, paymentSummary, withinMonthSummary } from '../texts';

export type KindData = {
  category: Category;
  /** "🏖 Отпуск" */
  label: string;
  /** what its set kind is set to («Траты с лимитом», "пн, чт", "каждый месяц", a fund's); null — nothing yet */
  summary: string | null;
};

async function summaryOf(c: Category): Promise<string | null> {
  if (c.plan_kind === 'fund') {
    const f = await getFund(c.id);
    return f && !f.closed_ym ? fundSummary(f.target_minor, f.currency, f.due, f.period) : null;
  }
  if (c.plan_kind === 'limit') return LIMIT_SUMMARY;
  if (c.plan_kind !== 'regular') return null;
  const [own, schedule] = await Promise.all([categoryPayment(c.id), categorySchedule(c.id)]);
  if (own) return paymentSummary(own);
  return schedule ? withinMonthSummary(schedule.every, schedule.weekdays, schedule.until) : null;
}

/** null while loading or for a category without a kind of its own (a system or a transfer one). */
export function useKindData(categoryId: number) {
  const [data, setData] = useState<KindData | null>(null);
  const latest = useLatestRequest();
  const load = useCallback(() => {
    const keep = latest();
    (async (): Promise<KindData | null> => {
      const c = await getCategory(categoryId);
      if (!c || isSystemCategory(c) || isTransferCategory(c)) return null;
      return { category: c, label: `${c.emoji || ''} ${c.name}`.trim(), summary: await summaryOf(c) };
    })()
      .then(keep(setData))
      .catch(keep((e: unknown) => console.error('load category kind failed', e)));
  }, [categoryId, latest]);
  useEffect(() => {
    load();
    return onTransactionsChanged(load);
  }, [load]);
  return data;
}

// What «Траты» cover: a month (the default, with the plan) or a day / week / year around an anchor, or a range; opened
// from elsewhere (a day of the operations, «Итоги 2026») — that period.
import { useEffect, useState } from 'react';
import { RouteProp, useRoute } from '@react-navigation/native';
import { DayRange, parseDayKey, PeriodKind, periodRange, shiftAnchor, weekInMonth } from '@/shared/lib/dateRange';
import { TabParamList } from '@/shared/navigation/navigation';
import { useStatsBack } from './useStatsBack';

/** `setTab`: a state's setter (the same every render) — «Траты» shown when opened from elsewhere */
export function useStatsPeriod(setTab: (tab: 'spending') => void) {
  const [kind, setKind] = useState<PeriodKind>('month');
  const [anchor, setAnchor] = useState(() => new Date());
  const [custom, setCustom] = useState<DayRange | null>(null);

  // from a day header in the transactions list: that day's stats
  const route = useRoute<RouteProp<TabParamList, 'Stats'>>();
  const { day, year, nonce } = route.params ?? {};
  useEffect(() => {
    if (day === undefined) return;
    setTab('spending');
    setKind('day');
    setAnchor(new Date(day * 1000));
  }, [day, nonce, setTab]);
  // «Итоги 2026» past its stories: the year's stats
  useEffect(() => {
    if (year === undefined) return;
    setTab('spending');
    setKind('year');
    setAnchor(new Date(year, 6, 1));
  }, [year, nonce, setTab]);

  // opened from elsewhere: back returns there, the stats as usual next time
  useStatsBack(() => {
    setKind('month');
    setAnchor(new Date());
  });

  // a week across two months shows only its days in one month (the arrows step to the other part)
  const range: DayRange | null =
    kind === 'custom'
      ? custom
      : kind === 'month'
        ? null
        : kind === 'week'
          ? weekInMonth(anchor)
          : periodRange(kind, anchor);
  /** previous / next day, week (part) or year */
  const step = (delta: number) =>
    setAnchor((a) => {
      if (kind !== 'week' || !range) return shiftAnchor(kind as 'day', a, delta);
      const edge = parseDayKey(delta < 0 ? range.from : range.to);
      return new Date(edge.getFullYear(), edge.getMonth(), edge.getDate() + delta);
    });
  /** a period of the menu, from today («Свой период» — `pickRange`) */
  const pick = (k: PeriodKind) => {
    setKind(k);
    setAnchor(new Date());
  };
  const pickRange = (r: DayRange) => {
    setCustom(r);
    setKind('custom');
  };
  return { kind, range, custom, step, pick, pickRange };
}

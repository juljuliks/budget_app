import React, { useLayoutEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { PLAN_MONTHS_AHEAD, ymOf } from '@/db/plans';
import Segmented from '@/shared/ui/Segmented';
import { dayKeyOf, PeriodKind, periodLabel } from '@/shared/lib/dateRange';
import { useDisplayCurrency } from '@/shared/settings/displayCurrency';
import { colors } from '@/shared/theme/theme';
import PeriodStatsView from './period/PeriodStatsView';
import YearStatsView from './period/YearStatsView';
import { ReportBanner } from '@/features/month-report';
import { monthTitle } from '@/shared/lib/dates';
import PeriodNav from './parts/PeriodNav';
import { useStatsPeriod } from './model/useStatsPeriod';
import { useTapOutside } from './model/useTapOutside';
import CloseBanner from './parts/CloseBanner';
import PlanAlert from './parts/PlanAlert';
import RangeSheet from './parts/RangeSheet';
import StatsTitle from './parts/StatsTitle';
import StatsView from './month/StatsView';
import PeriodSheet from './parts/PeriodSheet';
import { space } from '@/shared/theme/tokens';

// the month's spending, or its plan: the ring, its legend and the categories under it
const TABS = [
  ['spending', 'Траты'],
  ['plan', 'План'],
] as const;
type Tab = (typeof TABS)[number][0];

/**
 * "Статистика" tab: «Траты» — stats for a period (a month by default, its plan changed right there); «План» — the
 * month's plans by category. Plan-vs-actual by months — a page, «История по месяцам ›» at the end of the period list.
 */
export default function StatsHome() {
  const now = new Date();
  const navigation = useNavigation();
  // the month of the stats
  const [period, setPeriod] = useState({ year: now.getFullYear(), month: now.getMonth() });
  // the stats are shown converted to the app's currency (Настройки → Валюта)
  const currency = useDisplayCurrency();

  const [tab, setTab] = useState<Tab>('spending');
  // a mark of the month's bar picked: let go by a tap anywhere else on the screen
  const tapOutside = useTapOutside();
  const { kind, range, custom, step, pick: pickKind, pickRange } = useStatsPeriod(setTab);
  const [menuOpen, setMenuOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);

  const ym = ymOf(period.year, period.month);
  // the stats go some months ahead: nothing spent yet, their plans made in advance
  const maxYm = ymOf(now.getFullYear(), now.getMonth() + PLAN_MONTHS_AHEAD);
  const shownYm = ym > maxYm ? maxYm : ym;
  const shown = shownYm === ym ? period : { year: now.getFullYear(), month: now.getMonth() };

  const shift = (delta: number) =>
    setPeriod(() => {
      const d = new Date(shown.year, shown.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });

  // the plan is a month's: «План» shows the month whatever period «Траты» show
  const planTab = tab === 'plan';
  const byPeriod = !planTab && kind !== 'month';
  const today = dayKeyOf(now);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: () => <StatsTitle kind={kind} plan={planTab} onPick={() => setMenuOpen(true)} />,
    });
  }, [navigation, kind, planTab]);

  function pick(k: PeriodKind) {
    setMenuOpen(false);
    // the calendar sheet comes up once the list has slid away
    if (k === 'custom') {
      setTimeout(() => setCalendarOpen(true), 220);
      return;
    }
    pickKind(k);
  }

  return (
    <View style={styles.screen} onTouchStart={tapOutside.onTouchStart} onTouchEnd={tapOutside.onTouchEnd}>
      {/* the 1st to the 3rd: a month over to close */}
      <CloseBanner />
      {/* the overspend's alert: the current month's stats only (not a past month, a year or a period) */}
      {!byPeriod && !planTab && shownYm === ymOf(now.getFullYear(), now.getMonth()) ? (
        <PlanAlert currency={currency} />
      ) : null}
      {/* a fresh report (the 24th to the 7th): its stories */}
      <ReportBanner />
      {/* the reports and the alerts over them: the tabs right over the month */}
      <Segmented options={TABS} value={tab} onChange={setTab} style={styles.segmented} />

      {byPeriod && range ? (
        <PeriodNav
          unit="период"
          label={periodLabel(kind, range)}
          onPick={kind === 'custom' ? () => setCalendarOpen(true) : undefined}
          onPrev={() => step(-1)}
          onNext={() => step(1)}
          nextDisabled={range.to >= today}
        />
      ) : (
        <PeriodNav
          unit="месяц"
          label={monthTitle(shown.year, shown.month)}
          onPrev={() => shift(-1)}
          onNext={() => shift(1)}
          nextDisabled={shownYm >= maxYm}
        />
      )}

      <View style={styles.body}>
        {/* a year: its report on one page */}
        {byPeriod && range && kind === 'year' ? <YearStatsView key={range.from} range={range} /> : null}
        {byPeriod && range && kind !== 'year' ? (
          <PeriodStatsView
            key={`${range.from}-${range.to}`}
            range={range}
            normLabel={kind === 'day' ? 'на день' : kind === 'week' ? 'на неделю' : 'на период'}
          />
        ) : null}
        {!byPeriod ? (
          <StatsView
            year={shown.year}
            month={shown.month}
            currency={currency}
            view={planTab ? 'plan' : 'spent'}
            tapOutside={tapOutside}
          />
        ) : null}
      </View>

      <PeriodSheet visible={menuOpen} kind={kind} onPick={pick} onClose={() => setMenuOpen(false)} />

      <RangeSheet
        visible={calendarOpen}
        value={custom}
        onApply={(r) => {
          pickRange(r);
          setCalendarOpen(false);
        }}
        onClose={() => setCalendarOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // the banners (or the tabs): room under the header
  screen: { flex: 1, backgroundColor: colors.bg, paddingTop: space[12] },
  body: { flex: 1 },
  segmented: { marginHorizontal: space[16], marginBottom: space[8] },
});

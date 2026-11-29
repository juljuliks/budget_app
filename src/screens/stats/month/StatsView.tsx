import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useHideAmounts } from '@/shared/settings/hideAmounts';
import { useRowMenuUsed } from '@/shared/settings/rowMenuHint';
import Loading from '@/shared/ui/Loading';
import type { Currency } from '@/db/fx';
import { currentYm, ymOf } from '@/db/plans';
import { splitUnplanned } from '@/entities/plan';
import { MonthReportRow } from '@/features/month-report';
import { daysInMonth } from '@/shared/lib/dateRange';

import { openCategory, useOpenCategoryTransactions } from '@/shared/navigation/navigation';
import { openMonthClose } from '@/shared/navigation/sheets';
import { useFabOnScroll } from '@/shared/lib/useFabOnScroll';
import Fab from '@/shared/ui/Fab';
import StickyScrollView from '@/shared/ui/StickyScrollView';
import { useMonthData } from './model/useMonthData';
import { useMonthUsual } from './model/useMonthUsual';
import { useMonthSavings } from './model/useMonthSavings';
import { categoryRowOf } from './parts/categoryRowOf';
import MonthSheets, { FundOpen, SubsOpen } from './parts/MonthSheets';
import MonthDonut from './parts/MonthDonut';
import MonthTotal from './parts/MonthTotal';
import CarryLines from './parts/CarryLines';
import NoPlan from './parts/NoPlan';
import { donutInput } from './parts/donutInput';
import { usePlanSheets } from './parts/usePlanSheets';
import { planList } from './parts/planList';
import type { DonutView } from './model/donutSlices';
import { fundSpentOf } from './parts/FundStatRow';
import { monthTail } from './parts/monthTail';
import { savingsSection } from './parts/savingsSection';
import { fundActions, ROW_MENU_HINT } from './parts/rowActions';
import { spentFunds, typeSections, unplannedSection } from './parts/sections';
import { styles } from './parts/styles';
import { usePerfMark } from '@/shared/lib/usePerfMark';

type Props = { year: number; month: number; currency: Currency; view: DonutView };

/**
 * A month: «Траты» — the spending's ring, the month against its plan, the categories by section, "Вне плана",
 * «Сбережения»; «План» — the plan's ring and the categories' plans by section, no spending.
 */
export default function StatsView({ year, month, currency, view }: Props) {
  const hidden = useHideAmounts();
  const { stats, share, today, marks, load, failed } = useMonthData(year, month, currency);
  usePerfMark('stats', !!stats);
  const openTransactions = useOpenCategoryTransactions();
  // «Сбережения»: what goes to savings against the plan; ⓘ — what the overspend took
  // in the currency of the month's budget, as its "Итоги" (the funds' progress — in their own)
  const savings = useMonthSavings(ymOf(year, month), currency, hidden);
  // the current month: "+44% к обычному" under a category spent well off its usual
  const usual = useMonthUsual(ymOf(year, month), currency);
  const [lessOpen, setLessOpen] = useState(false);
  const [subsOpen, setSubsOpen] = useState<SubsOpen | null>(null);
  const [fundSheet, setFundSheet] = useState<FundOpen | null>(null);
  // the plan, changed here: its budget, «＋», an amount, the carry
  const plan = usePlanSheets(ymOf(year, month), currency);
  const fab = useFabOnScroll();
  // «Зажмите категорию — …»: until a long press's button is used once
  const menuUsed = useRowMenuUsed();

  if (!stats) return <Loading failed={failed} onRetry={load} />;

  // the categories without a plan and the uncategorized: one "Вне плана" section at the bottom, with the budget's share
  const split = splitUnplanned(stats.groups, (c) => c.limit_minor !== null);
  // the plan's categories and the share outside them: what's left of both (an overspend outside the plan too)
  const plannedAll = stats.planned_minor + share;
  // the current month: a tick on each flexible category's bar where an even pace would be today
  const ym = ymOf(year, month);
  const evenPace = ym === currentYm() ? new Date().getDate() / daysInMonth(ym) : undefined;
  const rowOf = categoryRowOf({
    stats,
    ym,
    evenPace,
    dim: daysInMonth(ym),
    today,
    usual,
    plan,
    openTransactions,
    openSubs: setSubsOpen,
  });

  return (
    <View style={styles.screen}>
      <StickyScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        testID="month-stats"
        onScroll={fab.onScroll}
        scrollEventThrottle={100}
      >
        {/* a month that is over: its report on top */}
        {ym < currentYm() ? (
          <View style={styles.report}>
            <MonthReportRow ym={ym} />
          </View>
        ) : null}
        {view === 'plan' && plannedAll <= 0 ? null : (
          <MonthDonut
            stats={stats}
            view={view}
            plannedAll={plannedAll}
            input={donutInput(
              split.groups,
              { share, spent: split.spent },
              savings.section,
              plan.shareBase(plannedAll).minor,
            )}
            word={plan.shareBase(plannedAll).word}
            onBudget={plan.openBudget}
          />
        )}
        {view === 'plan' ? (
          <>
            {plannedAll > 0 ? null : <NoPlan onBudget={plan.openBudget} />}
            {planList(plan, ym, currency, {
              subs: (i) => setSubsOpen({ id: i.category_id, name: i.name, emoji: i.emoji }),
              fund: (i) => setFundSheet({ id: i.category_id, label: `${i.emoji || ''} ${i.name}`.trim() }),
            })}
          </>
        ) : (
          <>
            {plannedAll > 0 ? (
              <MonthTotal stats={stats} ym={ym} plannedAll={plannedAll} evenPace={evenPace} marks={marks} />
            ) : (
              <NoPlan onBudget={plan.openBudget} />
            )}
            <CarryLines p={plan.p} onOpen={plan.openCarry} />

            {!menuUsed && (stats.categories.length > 0 || spentFunds(stats).length) ? (
              <Text style={styles.longPressHint}>{ROW_MENU_HINT}</Text>
            ) : null}
            {stats.categories.length === 0 && !spentFunds(stats).length ? (
              <Text style={styles.hint}>В этом месяце трат нет.</Text>
            ) : (
              typeSections(stats, split.groups, rowOf, plan.shareBase(plannedAll))
            )}
            {unplannedSection(stats, split, share, rowOf, hidden, plan.shareBase(plannedAll))}

            {/* savings after the spending: during the month what is spent is what is looked at */}
            {savingsSection(savings.section, savings.currency, {
              less: () => setLessOpen(true),
              close: openMonthClose,
              longPressCategory: (id) => {
                const c = stats.categories.find((x) => x.category_id === id);
                setSubsOpen({ id, name: c?.name ?? '', emoji: c?.emoji ?? null, view: 'upcoming' });
              },
              fundActions: (id, name) => fundActions(id, ym, openTransactions, () => setFundSheet({ id, label: name })),
              onLongPressLocked: plan.openBudget,
              // a fund spent from: said under its part; without one there — in "Копилки"
              fundSpent: fundSpentOf(stats, ym, hidden),
              openCategory,
            })}
            {monthTail({ stats, ym, hidden, savings: savings.section, openTransactions, openFund: setFundSheet })}
          </>
        )}

        <MonthSheets
          ym={ym}
          currency={currency}
          savings={savings}
          plan={plan}
          lessOpen={lessOpen}
          onCloseLess={() => setLessOpen(false)}
          subs={subsOpen}
          onCloseSubs={() => setSubsOpen(null)}
          fund={fundSheet}
          onCloseFund={() => setFundSheet(null)}
        />
      </StickyScrollView>
      {/* out of the scroll's children: a section coming or going doesn't remount them */}
      {plan.sheets}
      {/* "Добавить в план": step 1 the category, step 2 its amount; hidden while scrolling down */}
      {fab.shown ? <Fab onPress={plan.openAdd} accessibilityLabel="Добавить в план" /> : null}
    </View>
  );
}

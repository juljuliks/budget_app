// The month's end: «Сбережения», then "Копилки", the refunds without a category, what has no rate. A plain function
// returning a fragment: StickyScrollView sticks the SectionHeaders among its children only.
import React from 'react';
import { Text } from 'react-native';
import type { MonthStats } from '@/db/plans';
import { monthDays } from '@/shared/lib/dateRange';
import { formatMoneyWithCurrency } from '@/shared/lib/money';
import { NO_RATE } from '@/shared/lib/strings';
import { openCategory, type useOpenCategoryTransactions } from '@/shared/navigation/navigation';
import { openMonthClose } from '@/shared/navigation/sheets';
import RefundsRow from '../../parts/RefundsRow';
import type { SavingsSection } from '../model/savingsSection';
import FundStatRow, { fundSpentOf } from './FundStatRow';
import type { FundOpen, SubsOpen } from './MonthSheets';
import { savingsSection } from './savingsSection';
import type { useMonthSavings } from '../model/useMonthSavings';
import { fundActions } from './rowActions';
import { fundsSection } from './sections';
import { styles } from './styles';

type Savings = {
  stats: MonthStats;
  ym: string;
  hidden: boolean;
  savings: ReturnType<typeof useMonthSavings>;
  openTransactions: ReturnType<typeof useOpenCategoryTransactions>;
  openLess: () => void;
  openSubs: (s: SubsOpen) => void;
  openFund: (f: FundOpen) => void;
  openBudget: () => void;
};

/** «Сбережения» after the spending (during the month what is spent is what is looked at): its parts and their links. */
export function monthSavings(m: Savings) {
  const { stats, ym, hidden, openTransactions } = m;
  return savingsSection(m.savings.section, m.savings.currency, {
    less: m.openLess,
    close: openMonthClose,
    longPressCategory: (id) => {
      const c = stats.categories.find((x) => x.category_id === id);
      m.openSubs({ id, name: c?.name ?? '', emoji: c?.emoji ?? null, view: 'upcoming' });
    },
    fundActions: (id, name) => fundActions(id, ym, openTransactions, () => m.openFund({ id, label: name })),
    onLongPressLocked: m.openBudget,
    // a fund spent from: said under its part; without one there — in "Копилки"
    fundSpent: fundSpentOf(stats, ym, hidden),
    openCategory,
  });
}

type Tail = {
  stats: MonthStats;
  ym: string;
  hidden: boolean;
  savings: SavingsSection | null;
  openTransactions: ReturnType<typeof useOpenCategoryTransactions>;
  openFund: (f: FundOpen) => void;
};

export function monthTail({ stats, ym, hidden, savings, openTransactions, openFund }: Tail) {
  return (
    <>
      {fundsSection(
        stats,
        (f) => (
          <FundStatRow
            key={f.category_id}
            f={f}
            ym={ym}
            currency={stats.currency}
            hidden={hidden}
            actions={fundActions(f.category_id, ym, openTransactions, () =>
              openFund({ id: f.category_id, label: `${f.emoji || ''} ${f.name}`.trim() }),
            )}
          />
        ),
        savings,
      )}
      <RefundsRow
        amount={stats.refunds_unassigned_minor}
        currency={stats.currency}
        onPress={() => openTransactions(null, monthDays(ym), ['refund'])}
      />
      {stats.other_currencies.length > 0 ? (
        <Text style={styles.hint}>
          {NO_RATE} {stats.other_currencies.map((o) => formatMoneyWithCurrency(o.spent_minor, o.currency)).join(', ')}
        </Text>
      ) : null}
    </>
  );
}

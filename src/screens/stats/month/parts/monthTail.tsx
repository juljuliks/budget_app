// The month's end, after «Сбережения»: "Копилки", the refunds without a category, what has no rate. A plain function
// returning a fragment: StickyScrollView sticks the SectionHeaders among its children only.
import React from 'react';
import { Text } from 'react-native';
import type { MonthStats } from '@/db/plans';
import { monthDays } from '@/shared/lib/dateRange';
import { formatMoneyWithCurrency } from '@/shared/lib/money';
import { NO_RATE } from '@/shared/lib/strings';
import type { useOpenCategoryTransactions } from '@/shared/navigation/navigation';
import RefundsRow from '../../parts/RefundsRow';
import type { SavingsSection } from '../model/savingsSection';
import FundStatRow from './FundStatRow';
import type { FundOpen } from './MonthSheets';
import { fundActions } from './rowActions';
import { fundsSection } from './sections';
import { styles } from './styles';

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

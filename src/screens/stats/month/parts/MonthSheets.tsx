import React from 'react';
import { categoryLabel } from '@/db/categories';
import type { Currency } from '@/db/fx';
import { FundSheet } from '@/features/fund';
import { type PaymentsView, RecurringPaymentsSheet } from '@/features/recurring-payments';
import { formatWithCurrency } from '@/shared/lib/money';
import { openCategory } from '@/shared/navigation/navigation';
import SavingsLessSheet from '../../plan/parts/SavingsLessSheet';
import { lessTarget, useMonthSavings } from '../model/useMonthSavings';
import type { PlanSheets } from './usePlanSheets';

export type SubsOpen = { id: number; name: string; emoji: string | null; view?: PaymentsView };
export type FundOpen = { id: number; label: string };

type Props = {
  ym: string;
  currency: Currency;
  savings: ReturnType<typeof useMonthSavings>;
  plan: PlanSheets;
  lessOpen: boolean;
  onCloseLess: () => void;
  subs: SubsOpen | null;
  onCloseSubs: () => void;
  fund: FundOpen | null;
  onCloseFund: () => void;
};

/** Over the month: why the savings are less, a category's payments, a fund. */
export default function MonthSheets({ ym, currency, savings, plan, lessOpen, subs, fund, ...on }: Props) {
  return (
    <>
      <SavingsLessSheet
        ym={ym}
        currency={savings.currency}
        less={savings.view?.less ?? null}
        visible={lessOpen}
        money={(minor) => formatWithCurrency(minor, savings.currency)}
        onClose={on.onCloseLess}
        onOpen={(id) => plan.openAmount(lessTarget(savings.view, id))}
      />
      <RecurringPaymentsSheet
        ym={subs !== null ? ym : null}
        category={subs ?? { id: 0, name: '', emoji: null }}
        currency={currency}
        view={subs?.view}
        onClose={on.onCloseSubs}
        onEditAmount={() => subs && plan.openItem(subs.id, categoryLabel(subs), on.onCloseSubs)}
      />
      <FundSheet
        categoryId={fund?.id ?? null}
        label={fund?.label ?? ''}
        onClose={on.onCloseFund}
        // a fund is changed on its category's page
        onEdit={() => {
          on.onCloseFund();
          if (fund) openCategory(fund.id);
        }}
      />
    </>
  );
}

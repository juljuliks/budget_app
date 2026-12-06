import React from 'react';
import { StyleSheet, Text } from 'react-native';
import type { UseFormReturn } from 'react-hook-form';
import { formatWithCurrency } from '@/shared/lib/money';
import { formStyles } from '@/shared/theme/formStyles';
import { colors } from '@/shared/theme/theme';
import { font, weight } from '@/shared/theme/tokens';
import MonthDays from './MonthDays';
import type { PlanAmountTarget } from './PlanAmountModal';
import RegularFields from './RegularFields';
import { REGULAR_HINT } from './sheetOptions';
import type { PlanSheetForm } from './usePlanSheetData';

type Props = {
  ym: string;
  target: PlanAmountTarget;
  form: UseFormReturn<PlanSheetForm>;
  /** how often can be changed here (not a past month's plan) */
  editable: boolean;
  /** a past month: rarer than monthly — its amount is its category's, shown only */
  fixed: boolean;
};

/**
 * "Регулярный платёж" in the plan's sheet (its category without "Подписки"): its schedule (RegularFields; saved to its
 * category) under the amount; a past month's — how often as a line and the month's days, or, rarer than monthly, the
 * amount shown only.
 */
export default function RegularPart({ ym, target, form, editable, fixed }: Props) {
  if (fixed)
    return (
      <>
        <Text style={styles.amount}>{`В плане — ${formatWithCurrency(target.limit_minor, target.currency)}`}</Text>
        <Text style={formStyles.hint}>{REGULAR_HINT}</Text>
      </>
    );
  if (editable)
    return (
      <RegularFields
        ym={ym}
        categoryId={target.category_id}
        form={form as unknown as Parameters<typeof RegularFields>[0]['form']}
      />
    );
  return <MonthDays ym={ym} schedule form={form as unknown as Parameters<typeof MonthDays>[0]['form']} />;
}

const styles = StyleSheet.create({
  amount: { fontSize: font.title, fontWeight: weight.semibold, color: colors.text },
});

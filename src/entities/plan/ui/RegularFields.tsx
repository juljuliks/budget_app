import React from 'react';
import { isMonthly, MONTHLY, Period } from '@/domain/period';
import { StyleSheet, Text, View } from 'react-native';
import { Controller, UseFormReturn, useWatch } from 'react-hook-form';
import type { Currency } from '@/db/fx';
import { WEEKDAYS } from '@/shared/lib/dates';
import Chip from '@/shared/ui/Chip';
import { formStyles } from '@/shared/theme/formStyles';
import CategoryPaymentFields, { CategoryPaymentForm } from './CategoryPaymentFields';
import { RepeatForm, UntilField } from './UntilField';
import MonthDays from './MonthDays';
import { space } from '@/shared/theme/tokens';

/** How often: within the month (every day, on weekdays) or every month (`period` MONTHLY; rarer — a fund now, kept as it was). */
export type RegularEvery = 'day' | 'week' | 'month';
export type RegularForm = RepeatForm & {
  every: RegularEvery;
  period: Period;
  weekdays: number;
  next: string | null;
  /** within the month: the days marked in this month's calendar (bit d − 1 for day d); null — by the schedule */
  days?: number | null;
};
const EVERY: Array<[RegularEvery, string]> = [
  ['day', 'Каждый день'],
  ['week', 'Каждую неделю'],
  ['month', 'Каждый месяц'],
];
// Monday first: bit i is WEEKDAYS[(i + 1) % 7]
const DAYS = [0, 1, 2, 3, 4, 5, 6];

type Props = {
  ym: string;
  categoryId: number;
  form: UseFormReturn<RegularForm & { value: string; currency: Currency }>;
};

/** Rarer than monthly: a fund that repeats, on the category's page. */
const RARER_HINT = 'Реже раза в месяц — копилка с «Повторять» на странице категории.';

/**
 * "Регулярный платёж" in the plan's sheet: «Как часто» — every day or week (the weekdays, the times — MonthDays — and its
 * end, carried over each month) or every month (the charge's day and its end — CategoryPaymentFields); saved to its
 * category. The amount is the plan's (above). Only the plan: nothing is matched with operations.
 */
export default function RegularFields({ ym, categoryId, form }: Props) {
  const [every, period] = useWatch({ control: form.control, name: ['every', 'period'] });
  // another schedule: the days marked in the month's calendar go
  const unmark = () => form.setValue('days', null);
  const pickEvery = (e: RegularEvery) => {
    form.setValue('every', e, { shouldDirty: true });
    // monthly: a payment rarer than that (made before such became funds) too
    if (e === 'month') form.setValue('period', MONTHLY, { shouldDirty: true });
    unmark();
  };
  return (
    <View>
      <Text style={formStyles.label}>Как часто</Text>
      <View style={styles.chips}>
        {EVERY.map(([e, label]) => (
          <Chip
            key={e}
            label={label}
            selected={every === e && (e !== 'month' || isMonthly(period))}
            onPress={() => pickEvery(e)}
          />
        ))}
      </View>
      <Text style={formStyles.hint}>{RARER_HINT}</Text>
      {every === 'week' ? (
        <Controller
          control={form.control}
          name="weekdays"
          render={({ field }) => (
            <View style={[styles.chips, styles.days]}>
              {DAYS.map((i) => (
                <Chip
                  key={i}
                  label={WEEKDAYS[(i + 1) % 7]}
                  compact
                  selected={(field.value & (1 << i)) !== 0}
                  onPress={() => {
                    field.onChange(field.value ^ (1 << i));
                    unmark();
                  }}
                />
              ))}
            </View>
          )}
        />
      ) : null}
      {every !== 'month' ? (
        <>
          <MonthDays ym={ym} form={form} />
          {/* always carried over: its end — the times in this month are counted up to it too */}
          <UntilField ym={ym} form={form as unknown as UseFormReturn<RepeatForm>} />
          <Text style={formStyles.hint}>Повторяется каждый месяц, пока не задана дата окончания.</Text>
        </>
      ) : null}
      {every === 'month' ? (
        <CategoryPaymentFields
          ym={ym}
          categoryId={categoryId}
          form={form as unknown as UseFormReturn<CategoryPaymentForm>}
          planAmount
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  days: { marginTop: space[12] },
});

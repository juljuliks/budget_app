import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Controller, UseFormReturn, useWatch } from 'react-hook-form';
import type { Currency } from '@/db/fx';
import { categoryPayment } from '@/db/recurring';
import { dayTitle } from '@/shared/lib/dates';
import { periodText } from '@/shared/lib/format';
import { parseAmountOrZero, toInputValue } from '@/shared/lib/money';
import DateField from '@/shared/ui/DateField';
import { formStyles } from '@/shared/theme/formStyles';
import { UntilField, RepeatForm } from './UntilField';
import SavingFields from './SavingFields';
import { SavingChoice, usePaymentSaving } from '../model/usePaymentSaving';

/**
 * The category's own payment, monthly or rarer: its charge's day (`next`: the one the others are counted from, past this
 * month's too; a monthly one's is optional — with it its charges are counted and marked on the stats' bar), its end.
 */
export type CategoryPaymentForm = RepeatForm & {
  period: number;
  next: string | null;
  value: string;
  currency: Currency;
  /** "Откладывать каждый месяц?" (rarer than monthly), for "Сохранить" */
  saving: (SavingChoice & { startBad: boolean }) | null;
};

type Props = {
  ym: string;
  categoryId: number;
  form: UseFormReturn<CategoryPaymentForm>;
  /** in the plan's sheet: a monthly one's amount is the month's (kept), a rarer one's — its own */
  planAmount?: boolean;
};

/**
 * "Регулярный платёж", "Каждый месяц" … "Раз в год": "Дата списания" (monthly — "(необязательно)") and "Дата окончания"; its saved payment comes back
 * (amount, how often, the day as it was put in). Only the plan: each charge stands in its month (none before the month it
 * was made in), nothing is matched with operations.
 */
export default function CategoryPaymentFields({ ym, categoryId, form, planAmount }: Props) {
  const [period, next, value, currency] = useWatch({
    control: form.control,
    name: ['period', 'next', 'value', 'currency'],
  });
  // its saved payment (whether it is saved up for), or a new one; null — not known yet
  const [payment, setPayment] = useState<{ id?: number } | null>(null);
  const amount = parseAmountOrZero(value ?? '');
  const saving = usePaymentSaving(payment, period, amount || null, next);
  useEffect(() => {
    categoryPayment(categoryId)
      .then((own) => {
        if (own) {
          const prevValues = form.getValues() as unknown as Record<string, unknown>;
          const origDefaults = (form.formState.defaultValues ?? {}) as Record<string, unknown>;
          form.reset({
            ...origDefaults,
            ...(planAmount && own.period === 1
              ? {}
              : { value: toInputValue(own.amount_minor), currency: own.currency }),
            period: own.period,
            next: own.due,
            until: own.until,
          });
          // re-apply user changes to fields this component does not own (e.g. every, weekdays)
          const ownedFields = ['period', 'next', 'until', 'value', 'currency', 'saving'];
          for (const key of Object.keys(origDefaults)) {
            if (!ownedFields.includes(key) && prevValues[key] !== origDefaults[key]) {
              form.setValue(key as keyof CategoryPaymentForm, prevValues[key] as never, { shouldDirty: true });
            }
          }
        }
        setPayment(own ? { id: own.id } : {});
      })
      .catch((e) => console.error('category payment failed', e));
    // once per category
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryId]);
  // what "Сохранить" sends
  const choiceKey = JSON.stringify([saving.choice, saving.startBad]);
  useEffect(() => {
    form.setValue('saving', saving.choice ? { ...saving.choice, startBad: saving.startBad } : null);
    // by its value
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choiceKey]);
  return (
    <View>
      {/* monthly: a day is optional — it puts the payment on the stats' bar, the month's pace counts it from that day */}
      <Controller
        control={form.control}
        name="next"
        render={({ field }) => (
          <DateField
            label={period === 1 ? 'Дата списания (необязательно)' : 'Дата списания'}
            value={field.value}
            format={dayTitle}
            sheetTitle="Дата списания"
            onChange={field.onChange}
            onClear={period === 1 ? () => field.onChange(null) : undefined}
          />
        )}
      />
      <Text style={formStyles.hint}>
        {period === 1
          ? next
            ? 'Сумма — в плане месяца, списание — в этот день каждого месяца.'
            : 'Сумма — в плане месяца. С датой платёж встанет на шкалу месяца в статистике.'
          : next
            ? `Следующие — ${periodText(period)} от этой даты; списание встанет в план своего месяца.`
            : 'Выберите дату списания.'}
      </Text>
      <UntilField ym={ym} form={form as unknown as UseFormReturn<RepeatForm>} />
      <SavingFields s={saving} amount={amount || null} currency={currency} due={next} />
    </View>
  );
}

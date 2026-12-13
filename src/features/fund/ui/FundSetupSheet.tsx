import React, { useEffect, useState } from 'react';
import { ONCE, Period } from '@/domain/period';
import { StyleSheet, Text, View } from 'react-native';
import type { Currency } from '@/db/fx';
import { currentYm, dueIn, fundContribution, getFund, monthsBetween } from '@/db/plans';
import { dayKeyOf } from '@/shared/lib/dateRange';
import { dayTitle } from '@/shared/lib/dates';
import { formatWithCurrency, parseAmountOrZero, toInputValue } from '@/shared/lib/money';
import BottomSheet, { SheetScrollView } from '@/shared/ui/BottomSheet';
import { SheetActions } from '@/shared/ui/Button';
import CurrencyButton from '@/shared/ui/CurrencyButton';
import TextField from '@/shared/ui/TextField';
import DateField from '@/shared/ui/DateField';
import { colors } from '@/shared/theme/theme';
import { useDisplayCurrency } from '@/shared/settings/displayCurrency';
import { saveCategoryFund } from '../model/commands';
import FundRepeat from './FundRepeat';
import { FUND_SWITCH, months, SAVE_FUND } from '../texts';
import { font, radius, space, weight } from '@/shared/theme/tokens';

type Draft = { target: string; currency: Currency; due: string | null; start: string; period: Period };

type Props = {
  /** null — closed */
  categoryId: number | null;
  /** "🏖 Отпуск" */
  label: string;
  onClose: () => void;
  /** saved (the category is a fund now) */
  onSaved: () => void;
};

/**
 * «Настроить» of a fund (its category's page, «В плане» — «Копилка»): how much by when, once or repeating (a payment
 * "Раз в год": its amount and charge's date — saved up for each charge), and what was saved before; the contribution a
 * month by them (the fund's own sum: what the plan gives it is the plan's). Its open fund comes back.
 */
export default function FundSetupSheet({ categoryId, label, onClose, onSaved }: Props) {
  const shown = useDisplayCurrency();
  const [draft, setDraft] = useState<Draft>({ target: '', currency: shown, due: null, start: '', period: ONCE });
  const [estimate, setEstimate] = useState<number | null>(null);
  useEffect(() => {
    if (categoryId === null) return;
    getFund(categoryId)
      .then((f) => {
        const open = f && !f.closed_ym ? f : null;
        setDraft(
          open
            ? {
                target: toInputValue(open.target_minor),
                currency: open.currency,
                due: open.due,
                start: open.start_minor ? toInputValue(open.start_minor) : '',
                period: open.period,
              }
            : { target: '', currency: shown, due: null, start: '', period: ONCE },
        );
      })
      .catch((e) => console.error('load fund failed', e));
  }, [categoryId, shown]);
  const target = parseAmountOrZero(draft.target);
  const start = parseAmountOrZero(draft.start) ?? 0;
  const ym = currentYm();
  useEffect(() => {
    if (categoryId === null || !target || !draft.due) {
      setEstimate(null);
      return;
    }
    let live = true;
    fundContribution(ym, categoryId, {
      target_minor: target,
      currency: draft.currency,
      due: draft.due,
      start_minor: start,
      period: draft.period,
    })
      .then((c) => {
        if (live) setEstimate(c);
      })
      .catch((e) => console.error('fund contribution failed', e));
    return () => {
      live = false;
    };
  }, [target, start, draft.due, draft.currency, draft.period, categoryId, ym]);
  // one that repeats: up to its next charge
  const count = draft.due ? monthsBetween(ym, dueIn(draft as { due: string }, ym).slice(0, 7)) : 0;
  const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
  const repeats = draft.period.unit !== 'once';
  const save = () => {
    if (categoryId === null || !target || !draft.due) return;
    saveCategoryFund(
      categoryId,
      label,
      { target_minor: target, currency: draft.currency, due: draft.due, start_minor: start, period: draft.period },
      onSaved,
    );
  };
  return (
    <BottomSheet visible={categoryId !== null} onClose={onClose} title={FUND_SWITCH}>
      <SheetScrollView contentContainerStyle={styles.content}>
        <Text style={styles.category}>{label}</Text>
        <TextField
          label={repeats ? 'Сумма платежа' : 'Сколько накопить'}
          amount
          large
          value={draft.target}
          onChangeText={(t) => set({ target: t })}
          accessibilityLabel={repeats ? 'Сумма платежа' : 'Сколько накопить'}
          right={<CurrencyButton value={draft.currency} onChange={(c) => set({ currency: c })} />}
        />
        <DateField
          label={repeats ? 'Дата списания' : 'К какой дате'}
          value={draft.due}
          format={dayTitle}
          suffix={draft.due && count ? ` · через ${months(count)}` : null}
          sheetTitle={repeats ? 'Дата списания' : 'К какой дате накопить'}
          // one that repeats: a past charge too (the next ones by the period)
          minDay={repeats ? undefined : dayKeyOf(new Date())}
          onChange={(d) => set({ due: d })}
        />
        <FundRepeat period={draft.period} onChange={(p) => set({ period: p })} />
        <TextField
          label="Уже отложено (необязательно)"
          amount
          value={draft.start}
          onChangeText={(t) => set({ start: t })}
          accessibilityLabel="Уже отложено"
        />
        <View style={styles.plate}>
          {estimate !== null ? (
            <Text
              style={styles.plateTitle}
            >{`${formatWithCurrency(estimate, draft.currency)} в месяц · ${months(count)}`}</Text>
          ) : (
            <Text style={[styles.plateTitle, styles.muted]}>
              {draft.due ? 'Введите, сколько накопить' : 'Выберите дату — посчитаем взнос в месяц'}
            </Text>
          )}
        </View>
        <SheetActions submit={{ title: SAVE_FUND, onPress: save, disabled: !target || !draft.due }} />
      </SheetScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space[20], paddingBottom: space[16] },
  category: { fontSize: font.body, color: colors.muted },
  plate: { backgroundColor: colors.fundBg, borderRadius: radius.lg, padding: space[12], marginTop: space[14] },
  plateTitle: { fontSize: font.body, fontWeight: weight.semibold, color: colors.fundText },
  muted: { color: colors.muted },
});

import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { formStyles } from '@/shared/theme/formStyles';
import { space } from '@/shared/theme/tokens';
import Segmented from '@/shared/ui/Segmented';
import { asCurrency } from '@/db/plans';
import type { Currency } from '@/db/fx';
import CurrencyButton from '@/shared/ui/CurrencyButton';
import StepSlider from '@/shared/ui/StepSlider';
import TextField from '@/shared/ui/TextField';
import { colors } from '@/shared/theme/theme';
import type { LockedDraft, LockedMode } from '@/shared/lib/lockedInput';

type Props = {
  /** at the left of the switch: whose it is («Каждый месяц», «В этом месяце») */
  label: string;
  draft: LockedDraft;
  /** the amount's currency: the budget's (a month) or the app's (the settings) */
  currency: string;
  onChange: (d: LockedDraft) => void;
  /** the amount's currency picked next to its field (the settings); none — the currency only named (a month's budget) */
  onCurrency?: (c: Currency) => void;
  /** the largest % that fits (a month: what the plan and the share outside it leave); more — faded, not picked */
  maxPct?: number;
  style?: StyleProp<ViewStyle>;
};

/** the slider's stops, % of the budget */
const STOPS = [0, 10, 20, 30, 40, 50];
// the savings' colour (the plan's 🔒)
const LOCKED = colors.savingsText;

/**
 * «🔒 Отложить сразу» typed — in the settings and in a month's sheet alike, laid out as the budget sheet's «На траты вне
 * плана»: its label and "% | GEL" in a row, under them a slider of 0…50% by 10 or the amount's field in the currency
 * (another % — as an amount). Switched — nothing picked (a % and an amount aren't the same number).
 */
export default function LockedInput({ label, draft, currency, onChange, onCurrency, maxPct, style }: Props) {
  const pct = draft.mode === 'pct';
  return (
    <View style={style}>
      <View style={styles.title}>
        <Text style={[formStyles.label, styles.label]}>{label}</Text>
        <Segmented
          options={
            [
              ['pct', '%'],
              ['amount', currency],
            ] as const
          }
          value={draft.mode}
          onChange={(mode: LockedMode) => mode !== draft.mode && onChange({ mode, text: '' })}
          style={styles.mode}
        />
      </View>
      {pct ? (
        <StepSlider
          values={STOPS}
          // a % between the stops (an old month's 15%): no stop picked
          value={draft.text.trim() === '' ? -1 : Number(draft.text)}
          onChange={(v) => onChange({ mode: 'pct', text: String(v) })}
          max={maxPct}
          label={(v) => `${v}%`}
          color={LOCKED}
        />
      ) : (
        <TextField
          style={styles.field}
          amount
          compact
          value={draft.text}
          onChangeText={(text) => onChange({ ...draft, text })}
          placeholder="0"
          {...(onCurrency
            ? { right: <CurrencyButton value={asCurrency(currency)} onChange={onCurrency} /> }
            : { suffix: currency })}
          accessibilityLabel="Отложить сразу, сумма"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // as the budget sheet's «На траты вне плана»: the label and the switch in a row
  title: { flexDirection: 'row', alignItems: 'center', gap: space[6] },
  label: { marginBottom: 0, marginTop: 0, flexShrink: 1 },
  // the share's 56 a segment
  mode: { marginLeft: 'auto', width: 112 },
  field: { marginTop: space[6] },
});

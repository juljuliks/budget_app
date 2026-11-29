import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import type { Currency } from '@/db/fx';
import { asCurrency } from '@/db/plans';
import { LockedInput } from '@/entities/plan';
import { draftOfSetting, LockedDraft, lockedOfDraft } from '@/shared/lib/lockedInput';
import { formatWithCurrency } from '@/shared/lib/money';
import { AMOUNT_HINT, SAVE_FAILED } from '@/shared/lib/strings';
import { useDisplayCurrency } from '@/shared/settings/displayCurrency';
import { saveLockedAmount, saveLockedPct, useLockedSetting } from '@/shared/settings/lockedPct';
import { colors } from '@/shared/theme/theme';
import Button from '@/shared/ui/Button';
import { toastFailure } from '@/shared/ui/toast';
import { styles } from './styles';

// the savings' colour (the plan's 🔒)
const LOCKED = colors.savingsText;

/**
 * «🔒 Отложить сразу»: how much of each month's budget goes to the savings at once — a % of it or an amount (in the app's
 * currency; the same field as in a month's budget sheet). Not set (not the same as 0) — only what is left at the month's
 * end is saved. «Сохранить» while what is typed isn't saved: it applies to the current and coming months and the past
 * ones not closed.
 */
export default function LockedSetting() {
  const setting = useLockedSetting();
  const appCurrency = useDisplayCurrency();
  const [draft, setDraft] = useState<LockedDraft>(() => draftOfSetting(setting));
  // the setting read (or saved elsewhere): typed anew from it
  useEffect(() => setDraft(draftOfSetting(setting)), [setting]);
  // the amount's currency: picked next to its field (an amount saved — its own; else the app's)
  const [currency, setCurrency] = useState<Currency>(appCurrency);
  useEffect(
    () => setCurrency(setting?.kind === 'amount' ? asCurrency(setting.currency) : appCurrency),
    [setting, appCurrency],
  );
  const typed = lockedOfDraft(draft);
  const saved = draftOfSetting(setting);
  const changed =
    draft.mode !== saved.mode ||
    draft.text.trim() !== saved.text ||
    (draft.mode === 'amount' && setting?.kind === 'amount' && setting.currency !== currency);
  const save = () => {
    if (!typed) return;
    (typed.kind === 'pct' ? saveLockedPct(typed.pct) : saveLockedAmount(typed.minor, currency)).catch(
      toastFailure('save locked', SAVE_FAILED),
    );
  };
  return (
    <View style={styles.block}>
      <View style={styles.titleRow}>
        <Text style={[styles.label, styles.flex]}>🔒 Отложить сразу</Text>
        <Text style={[styles.value, { color: setting === null ? colors.muted : LOCKED }]}>
          {setting === null
            ? 'не задано'
            : setting.kind === 'pct'
              ? `${setting.pct}% бюджета`
              : formatWithCurrency(setting.minor, setting.currency)}
        </Text>
      </View>
      <Text style={styles.hint}>
        Каждый месяц столько от бюджета месяца сразу в сбережения: план и траты вне плана их не займут.
      </Text>
      <LockedInput
        label="Каждый месяц"
        draft={draft}
        currency={currency}
        onChange={setDraft}
        onCurrency={setCurrency}
      />
      {draft.text.trim() && !typed ? (
        <Text style={[styles.hint, styles.after, { color: colors.warn }]}>{AMOUNT_HINT}</Text>
      ) : null}
      {changed && typed ? <Button title="Сохранить" onPress={save} style={styles.save} /> : null}
      <Text style={[styles.hint, styles.after]}>
        Что план не распределит или категории не потратят — тоже в сбережения, как «💰 Сэкономлено». Новое значение — с
        этого месяца; у одного месяца — своё в его бюджете (✏️ у «Отложить сразу»).
      </Text>
    </View>
  );
}

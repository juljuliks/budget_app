import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AMOUNT_HINT } from '@/shared/lib/strings';
import type { PlanBudget } from '@/db/plans';
import { LockedInput } from '@/entities/plan';
import { LockedDraft, lockedOfDraft } from '@/shared/lib/lockedInput';
import { formatWithCurrency } from '@/shared/lib/money';
import { formStyles } from '@/shared/theme/formStyles';
import { space } from '@/shared/theme/tokens';
import BottomSheet from '@/shared/ui/BottomSheet';
import { SheetActions } from '@/shared/ui/Button';
import TextLink from '@/shared/ui/TextLink';
import { lockedOfForm } from '../model/budgetForm';
import { styles as plan } from './styles';

type Props = {
  visible: boolean;
  /** what the budget sheet has: its % or amount */
  start: LockedDraft;
  budget: PlanBudget | null;
  /** the amount typed in the budget sheet, in its currency */
  amount: number;
  currency: string;
  /** what the plan and the share outside it leave for 🔒 */
  room: number;
  onDone: (d: LockedDraft) => void;
  onSettings: () => void;
  onClose: () => void;
};

/**
 * ✏️ of «🔒 Отложить сразу» in the budget sheet: this month's % or amount (the same field as in the settings); «Готово»
 * hands it to the budget sheet, saved with it. The new months — the settings'.
 */
export default function LockedSheet({
  visible,
  start,
  budget,
  amount,
  currency,
  room,
  onDone,
  onSettings,
  onClose,
}: Props) {
  const [draft, setDraft] = useState(start);
  useEffect(() => {
    if (visible) setDraft(start);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- what the budget sheet had, taken when it opens
  }, [visible]);
  const money = (v: number) => formatWithCurrency(v, currency);
  const l = lockedOfForm(budget, draft.mode, draft.text, amount);
  const bad = !!draft.text.trim() && lockedOfDraft(draft) === null;
  const over = l.locked > room;
  // the slider's last stop that fits what the plan and the share outside it leave
  const maxPct = [10, 20, 30, 40, 50]
    .filter((p) => lockedOfForm(budget, 'pct', String(p), amount).locked <= room)
    .reduce((m, p) => Math.max(m, p), 0);
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Отложить сразу">
      <View style={styles.body}>
        <LockedInput label="В этом месяце" draft={draft} maxPct={maxPct} currency={currency} onChange={setDraft} />
        <Text style={[formStyles.hint, (over || bad) && plan.overText]}>
          {bad
            ? AMOUNT_HINT
            : over
              ? `Не помещается: свободно ${money(room)} — остальное занято планом и долей вне плана.`
              : l.kind === 'none'
                ? 'Не задано: в сбережения уйдёт только то, что останется в конце месяца.'
                : l.kind === 'pct' && l.taken > 0
                  ? `${l.pct}% бюджета — ${money(l.full)}, ${l.funds ? 'копилкам' : 'плану'} не хватило свободного −${money(Math.min(l.taken, l.full))}: отложено ${money(l.locked)}.`
                  : `${money(l.locked)} — сразу в сбережения в этом месяце: план и траты вне плана их не займут.`}
        </Text>
        <TextLink label="Все месяцы — в Настройках" onPress={onSettings} style={plan.settingsLink} />
        <SheetActions
          submit={{ title: 'Готово', onPress: () => onDone(draft), disabled: bad || over }}
          onCancel={onClose}
        />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: space[20] },
});

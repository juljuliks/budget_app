import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { PlanKind } from '@/db/plans';
import RadioGroup from '@/shared/ui/RadioGroup';
import { formStyles } from '@/shared/theme/formStyles';
import { colors } from '@/shared/theme/theme';
import { KIND_NAMES } from './sheetOptions';
import { font, radius, space } from '@/shared/theme/tokens';

/** The kinds picked in the plan's sheet (a fund — on its category's page), as the category's page had them. */
const KINDS: ReadonlyArray<readonly [PlanKind, string, string]> = [
  ['subs', KIND_NAMES.subs, 'Обеды, аренда, связь — каждый день, неделю или месяц'],
  ['limit', KIND_NAMES.limit, 'Еда, кафе, одежда — сумма меняется, следим, сколько осталось'],
  ['fixed', KIND_NAMES.fixed, 'Подарок, ремонт, врач — только в плане этого месяца'],
];

/**
 * The plan's sheet: «В плане» — what the item is, its category's kind from this month on (a regular payment and a limit
 * are carried into the next months, a one-off payment isn't); a regular payment — «Как часто» under the amount. A past
 * month's — shown only; a fund's — set on its category's page.
 */
export default function KindPicker({ kind, onPick }: { kind: PlanKind; onPick?: (k: PlanKind) => void }) {
  if (!onPick || !KINDS.some(([k]) => k === kind))
    return (
      <View style={styles.plate}>
        <Text style={styles.kind}>{KIND_NAMES[kind]}</Text>
      </View>
    );
  return (
    <View style={styles.box}>
      <Text style={formStyles.label}>В плане</Text>
      <RadioGroup<PlanKind> options={KINDS} value={kind} onChange={onPick} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginBottom: space[12] },
  plate: {
    marginBottom: space[12],
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: space[14],
    paddingVertical: space[12],
  },
  kind: { fontSize: font.input, color: colors.text },
});

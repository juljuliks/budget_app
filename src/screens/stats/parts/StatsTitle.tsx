import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { PeriodKind } from '@/shared/lib/dateRange';
import { colors } from '@/shared/theme/theme';
import { font, space, weight } from '@/shared/theme/tokens';
import { ChevronDownIcon } from '@/shared/ui/icons';
import { PERIODS } from './PeriodSheet';

type Props = { kind: PeriodKind; plan: boolean; onPick: () => void };

/** The header title: it picks the period while the spending is shown — "Статистика за месяц ▾". */
export default function StatsTitle({ kind, plan, onPick }: Props) {
  if (plan) return <Text style={styles.title}>Статистика</Text>;
  return (
    <TouchableOpacity
      style={styles.titleRow}
      onPress={onPick}
      accessibilityRole="button"
      accessibilityLabel="Выбрать период"
    >
      <Text style={styles.title}>Статистика</Text>
      <Text style={styles.titlePeriod}>{PERIODS.find((p) => p[0] === kind)![2]}</Text>
      <View style={styles.titleArrow}>
        <ChevronDownIcon color={colors.accent} size={20} />
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space[6] },
  title: { fontSize: font.heading, fontWeight: weight.medium, color: colors.text },
  titlePeriod: { fontSize: font.heading, fontWeight: weight.medium, color: colors.accent },
  titleArrow: { marginTop: space[2] },
});

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Period, samePeriod } from '@/domain/period';
import { periodText } from '@/shared/lib/format';
import Chip from '@/shared/ui/Chip';
import { formStyles } from '@/shared/theme/formStyles';
import { space } from '@/shared/theme/tokens';
import { REPEATS } from '../texts';

/**
 * A fund's «Повторять»: once (a holiday, a laptop) or every N months — a payment "Раз в год" (insurance, a yearly
 * subscription of its own): saved up for each charge in turn, from its date on by the period.
 */
export default function FundRepeat({ period, onChange }: { period: Period; onChange: (period: Period) => void }) {
  return (
    <View style={styles.box}>
      <Text style={formStyles.label}>Повторять</Text>
      <View style={styles.chips}>
        {REPEATS.map(([p, label]) => (
          <Chip key={label} label={label} selected={samePeriod(period, p)} onPress={() => onChange(p)} />
        ))}
      </View>
      {period.unit !== 'once' ? (
        <Text style={formStyles.hint}>
          {`Следующие — ${periodText(period)} от этой даты: копится заново к каждому списанию.`}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: space[12] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});

import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Checkbox from '@/shared/ui/Checkbox';
import { plural } from '@/shared/lib/format';
import { formStyles } from '@/shared/theme/formStyles';
import { ChevronRightIcon } from '@/shared/ui/icons';
import { formatWithCurrency } from '@/shared/lib/money';
import { colors } from '@/shared/theme/theme';
import { groupTotal } from '../model/groups';
import type { Section } from '../model/listData';
import { font, space, weight } from '@/shared/theme/tokens';

type Props = {
  section: Section;
  selecting: boolean;
  /** all its operations selected (headerChecked): only a header whose answer changed redraws */
  checked: boolean;
  /** a day's operations: all of them, once its checkbox was first ticked (else the ones loaded) */
  count: number;
  /** a day's spending (by day only) */
  spent: number;
  currency: string;
  /** the same function every render (with the section): the headers are memoized */
  onToggle: (section: Section) => void;
  /** the stats of this day */
  onOpenDay: (dayStart: number) => void;
};

/** A section's header in the operations list: a group's title, count and total, or a day's with its spending. */
/**
 * A section's operations all selected: a group's — once its checkbox was first ticked (`ids`, all of them); a day's — its
 * ids if known, else the ones loaded.
 */
export function headerChecked(section: Section, ids: number[] | undefined, selected: Set<number>): boolean {
  if (ids) return ids.every((id) => selected.has(id));
  return !section.group && section.data.every((r) => selected.has(r.id));
}

export default React.memo(OperationsSectionHeader);

function OperationsSectionHeader({ section, selecting, checked, count, spent, currency, onToggle, onOpenDay }: Props) {
  const g = section.group;
  if (g) {
    const n = g.count;
    return (
      <View style={[formStyles.sectionHeader, styles.header]}>
        {/* one operation: its own checkbox picks it, the header's would repeat it */}
        {selecting && n > 1 ? (
          <TouchableOpacity
            testID={`group-checkbox-${section.title}`}
            onPress={() => onToggle(section)}
            hitSlop={10}
            accessibilityRole="checkbox"
            accessibilityState={{ checked }}
          >
            <Checkbox checked={checked} size={18} />
          </TouchableOpacity>
        ) : null}
        <Text style={styles.title} numberOfLines={1}>
          {section.title} · {n} {plural(n, ['операция', 'операции', 'операций'])}
        </Text>
        <Text style={styles.amount}>{groupTotal(g)}</Text>
      </View>
    );
  }
  return (
    <View style={[formStyles.sectionHeader, styles.header]}>
      {/* selecting: the day's operations at once (as a group's; one operation has its own) */}
      {selecting && count > 1 ? (
        <TouchableOpacity
          testID={`day-checkbox-${section.key}`}
          onPress={() => onToggle(section)}
          hitSlop={10}
          accessibilityRole="checkbox"
          accessibilityState={{ checked }}
        >
          <Checkbox checked={checked} size={18} />
        </TouchableOpacity>
      ) : null}
      <Text style={styles.title}>{section.title}</Text>
      {/* more came back (refunds) than was spent: "+", green; a day of deposits only has no spending — nothing */}
      {spent > 0 ? (
        <Text style={styles.amount}>−{formatWithCurrency(spent, currency)}</Text>
      ) : spent < 0 ? (
        <Text style={[styles.amount, styles.cameBack]}>+{formatWithCurrency(-spent, currency)}</Text>
      ) : null}
      <TouchableOpacity
        accessibilityRole="button"
        onPress={() => onOpenDay(section.dayStart)}
        hitSlop={10}
        accessibilityLabel={`Траты за день: ${section.title}`}
      >
        <ChevronRightIcon color={colors.accent} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  title: { flex: 1, fontSize: font.meta, fontWeight: weight.semibold, color: colors.muted },
  amount: { fontSize: font.meta, fontWeight: weight.semibold, color: colors.text, fontVariant: ['tabular-nums'] },
  cameBack: { color: colors.income },
});

import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { DayKey, dayKeyOf } from '../lib/dateRange';
import { colors } from '../theme/theme';
import { radius, space, weight } from '../theme/tokens';
import { gridStyles, MonthHeader, monthWeeks } from './MonthGrid';

type Props = {
  /** the month shown ('YYYY-MM'), alone: no arrows */
  ym: string;
  /** the days marked */
  value: DayKey[];
  /** a day tapped: marked — unmarked, and back */
  onToggle: (day: DayKey) => void;
  /** days after it can't be marked (greyed), e.g. a regular payment's end */
  maxDay?: DayKey | null;
};

/** One month's grid (Monday first) for marking days, any number of them: each tap marks or unmarks a day. */
export default function DaysCalendar({ ym, value, onToggle, maxDay }: Props) {
  const month = useMemo(() => ({ y: Number(ym.slice(0, 4)), m: Number(ym.slice(5, 7)) - 1 }), [ym]);
  const weeks = useMemo(() => monthWeeks(month), [month]);
  const marked = new Set(value);
  const today = dayKeyOf(new Date());
  return (
    <View style={styles.wrap}>
      <MonthHeader month={month} />
      {weeks.map((week, r) => (
        <View key={r} style={gridStyles.row}>
          {week.map((day, i) => {
            if (!day) return <View key={i} style={gridStyles.cell} />;
            const on = marked.has(day);
            const off = !!maxDay && day > maxDay;
            return (
              <TouchableOpacity
                key={day}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on, disabled: off }}
                testID={`mark-${day}`}
                style={gridStyles.cell}
                onPress={() => onToggle(day)}
                disabled={off}
              >
                <View style={[styles.dot, on && styles.on]}>
                  <Text
                    style={[
                      gridStyles.day,
                      day === today && gridStyles.today,
                      on && styles.onText,
                      off && gridStyles.off,
                    ]}
                  >
                    {Number(day.slice(8))}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingVertical: space[4] },
  dot: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  on: { backgroundColor: colors.accent },
  onText: { color: colors.onAccent, fontWeight: weight.semibold },
});

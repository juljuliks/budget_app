import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useWatch, UseFormReturn } from 'react-hook-form';
import type { Currency } from '@/db/fx';
import { daysBits, regularDays, timesInMonth } from '@/db/plans';
import { longDay, MONTHS_GEN, MONTHS_PREP } from '@/shared/lib/dates';
import { plural } from '@/shared/lib/format';
import { formatWithCurrency, parseAmountOrZero } from '@/shared/lib/money';
import { formStyles } from '@/shared/theme/formStyles';
import { colors } from '@/shared/theme/theme';
import Button from '@/shared/ui/Button';
import DaysCalendar from '@/shared/ui/DaysCalendar';
import type { RegularForm } from './RegularFields';
import { everyText } from './sheetOptions';
import { font, space } from '@/shared/theme/tokens';

type Props = {
  ym: string;
  form: UseFormReturn<RegularForm & { value: string; currency: Currency }>;
  /** how often shown as a line («пн, чт · до 15 окт»): it can't be changed here (a past month's plan) */
  schedule?: boolean;
};

/**
 * A regular payment within the month in the plan's sheet: the times in the month and their sum («9 раз в октябре —
 * 180 ₾»; the amount each time typed above) and «Отметить в календаре» — the month's days, the schedule's marked, a tap
 * marks or unmarks one; this month's plan only.
 */
export default function MonthDays({ ym, form, schedule }: Props) {
  const [every, weekdays, until, value, currency, days] = useWatch({
    control: form.control,
    name: ['every', 'weekdays', 'until', 'value', 'currency', 'days'],
  });
  const [open, setOpen] = useState(false);
  if (every === 'month') return null;
  const unit = parseAmountOrZero(value ?? '') ?? 0;
  const times = timesInMonth(ym, every, weekdays, until, days);
  const month = Number(ym.slice(5)) - 1;
  const toggle = (day: string) => {
    const bySchedule = daysBits(regularDays(ym, every, weekdays, until));
    const bits = (days ?? bySchedule) ^ daysBits([day]);
    // as the schedule again: by it
    form.setValue('days', bits === bySchedule ? null : bits, { shouldDirty: true });
  };
  return (
    <View>
      {schedule ? (
        <Text style={styles.schedule}>{`${everyText(every, weekdays)}${until ? ` · до ${longDay(until)}` : ''}`}</Text>
      ) : null}
      <Text style={formStyles.hint}>
        {times || days != null
          ? `${times} ${plural(times, ['раз', 'раза', 'раз'])} в ${MONTHS_PREP[month]}${days != null ? ' по календарю' : ''}${unit ? ` — ${formatWithCurrency(unit * times, currency)}` : ''}`
          : 'Выберите дни недели'}
      </Text>
      <Button
        variant="text"
        title={open ? 'Скрыть календарь' : 'Отметить в календаре'}
        onPress={() => setOpen((o) => !o)}
        style={styles.calendarButton}
      />
      {open ? (
        <>
          <DaysCalendar
            ym={ym}
            value={regularDays(ym, every, weekdays, until, days)}
            maxDay={until}
            onToggle={toggle}
          />
          <Text style={formStyles.hint}>
            {`Отмеченные дни — только в плане ${MONTHS_GEN[month]}; следующие месяцы — по расписанию: ${everyText(every, weekdays)}.`}
          </Text>
          {days != null ? (
            <Button
              variant="text"
              title="Как в расписании"
              onPress={() => form.setValue('days', null, { shouldDirty: true })}
            />
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  schedule: { fontSize: font.body, color: colors.text, marginBottom: space[4] },
  calendarButton: { alignSelf: 'flex-start' },
});

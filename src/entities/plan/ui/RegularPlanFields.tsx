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
import { everyText, SCHEDULE_HINT } from './sheetOptions';
import { font, space } from '@/shared/theme/tokens';

type Props = { ym: string; form: UseFormReturn<RegularForm & { value: string; currency: Currency }> };

/**
 * A regular payment every day, week or month in the plan's sheet: how often it is (its category's, «пн, чт · до 15 окт»),
 * within the month the times and their sum («9 раз в октябре — 180 ₾»); the amount is typed above. Every month with a
 * day (set on its category's page): «каждый месяц · 20-го». Within the month «Отметить в календаре»: the month's days,
 * the schedule's marked — a tap marks or unmarks one; this month's plan only.
 */
export default function RegularPlanFields({ ym, form }: Props) {
  const [every, weekdays, until, value, currency, next, days] = useWatch({
    control: form.control,
    name: ['every', 'weekdays', 'until', 'value', 'currency', 'next', 'days'],
  });
  const [open, setOpen] = useState(false);
  const unit = parseAmountOrZero(value ?? '') ?? 0;
  const within = every !== 'month';
  const times = within ? timesInMonth(ym, every, weekdays, until, days) : 0;
  const month = Number(ym.slice(5)) - 1;
  const toggle = (day: string) => {
    if (!within) return;
    const schedule = daysBits(regularDays(ym, every, weekdays, until));
    const bits = (days ?? schedule) ^ daysBits([day]);
    // as the schedule again: by it
    form.setValue('days', bits === schedule ? null : bits, { shouldDirty: true });
  };
  return (
    <View>
      <Text
        style={styles.schedule}
      >{`${everyText(every, weekdays)}${every === 'month' && next ? ` · ${Number(next.slice(8))}-го` : ''}${until ? ` · до ${longDay(until)}` : ''}`}</Text>
      {within ? (
        <>
          <Text style={formStyles.hint}>
            {`${times} ${plural(times, ['раз', 'раза', 'раз'])} в ${MONTHS_PREP[month]}${days != null ? ' по календарю' : ''}${unit ? ` — ${formatWithCurrency(unit * times, currency)}` : ''}`}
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
        </>
      ) : null}
      <Text style={formStyles.hint}>{SCHEDULE_HINT}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  schedule: { fontSize: font.body, color: colors.text, marginBottom: space[4] },
  calendarButton: { alignSelf: 'flex-start' },
});

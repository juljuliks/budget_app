import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import { formatWithCurrency } from '@/shared/lib/money';
import { openReport } from '@/shared/navigation/reports';
import { ChevronRightIcon } from '@/shared/ui/icons';
import Masked from '@/shared/ui/Masked';
import { colors } from '@/shared/theme/theme';
import { putAside } from './model/reportView';
import { useMonthReport } from './model/useMonthReport';
import { styles } from './ui/styles';

/**
 * One line opening the report of a past month: "Отложено 1 200 ₾ · могли ещё 410 ₾ ›" (the stats of the month,
 * «История»).
 */
export default function MonthReportRow({ ym }: { ym: string }) {
  const r = useMonthReport(ym).report;
  // no plan that month: no report
  if (!r || !r.hasPlan) return null;
  // as the report says it: a month closed — what its «Итоги месяца» said
  const put = putAside(r);
  const money = (v: number) => formatWithCurrency(v, r.currency);
  // «Отложено» in the month's budget currency
  const saved = (v: number) =>
    formatWithCurrency(Math.round(r.savedIn ? v * r.savedIn.rate : v), r.savedIn?.currency ?? r.currency);
  return (
    <TouchableOpacity
      accessibilityRole="button"
      style={styles.row}
      onPress={() => openReport(ym)}
      accessibilityHint="Открыть отчёт за месяц"
    >
      <Text style={styles.rowText} numberOfLines={2}>
        {put === null ? (
          `Потрачено ${money(r.spent)}`
        ) : put >= 0 ? (
          <>
            Отложено <Masked style={styles.savedInline}>{saved(put)}</Masked>
          </>
        ) : (
          <Text style={styles.over}>Бюджет превышен на {saved(-put)}</Text>
        )}
        {r.couldSaveMore > 0 ? <Text style={styles.muted}> · могли ещё {money(r.couldSaveMore)}</Text> : null}
      </Text>
      <ChevronRightIcon color={colors.accent} />
    </TouchableOpacity>
  );
}

import React from 'react';
import { StyleSheet } from 'react-native';
import { MONTHS_NOM } from '@/shared/lib/dates';
import { plural } from '@/shared/lib/format';
import { openMonthReport, openYearReport } from '@/shared/navigation/sheets';
import Banner from '@/shared/ui/Banner';
import { freshMonth, freshYear } from '@/stats/reportWindow';
import { putAside, reportView } from './model/reportView';
import { useMonthReport } from './model/useMonthReport';
import { space } from '@/shared/theme/tokens';

const days = (n: number) => (n === 0 ? 'последний день' : `ещё ${n} ${plural(n, ['день', 'дня', 'дней'])}`);

function Card({ title, note, onPress }: { title: string; note: string; onPress: () => void }) {
  return <Banner tone="info" title={title} text={note} onPress={onPress} style={styles.card} />;
}

/**
 * Over the stats while a report is fresh (stats/reportWindow.ts): «Отчёт за октябрь · Отложено 1 150 ₾ · ещё 4 дня ›»
 * (till its month ends — «пока»), «Итоги 2026 · ещё 6 дней ›» — their stories. Past that the reports are pages.
 */
export default function ReportBanner() {
  const now = new Date();
  const month = freshMonth(now);
  const year = freshYear(now);
  const { report: r } = useMonthReport(month?.ym ?? null);
  const v = r && r.hasPlan ? reportView(r, r.currency) : null;
  // as the report says it: a month closed — what its «Итоги месяца» said
  const put = r ? putAside(r) : null;
  const ongoing = month !== null && month.ym === `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return (
    <>
      {month && v ? (
        <Card
          title={`Отчёт за ${MONTHS_NOM[Number(month.ym.slice(5)) - 1]}`}
          note={[
            put !== null && put >= 0 ? `${ongoing ? 'Пока отложено' : 'Отложено'} ${v.savedMoney(put)}` : '',
            days(month.daysLeft),
          ]
            .filter(Boolean)
            .join(' · ')}
          onPress={() => openMonthReport(month.ym)}
        />
      ) : null}
      {year ? (
        <Card title={`Итоги ${year.year}`} note={days(year.daysLeft)} onPress={() => openYearReport(year.year)} />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({ card: { marginHorizontal: space[16], marginBottom: space[8] } });

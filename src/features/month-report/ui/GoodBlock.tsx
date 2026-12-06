import React from 'react';
import { Text } from 'react-native';

import type { ReportView } from '../model/reportView';
import { CategoryLine, Line, YearInfo } from './Lines';
import { OutsideOpen, OutsideSpending } from './OutsideLines';
import ReportBlock from './ReportBlock';
import { styles } from './styles';

/**
 * What is already good: every amount with a plus — the plan's limits, the spending outside the plan within its share,
 * payments not paid (not in the year: they may be just late); in the header a year of it (the latest months' average × 12).
 */
export default function GoodBlock({ v, open, page }: { v: ReportView; open: OutsideOpen; page?: boolean }) {
  const { r, money, plus, perYear } = v;
  return (
    <ReportBlock
      page={page}
      good
      title="Что уже хорошо"
      right={
        v.goodMonth > 0 && v.goodAvg > 0 ? (
          <YearInfo
            style={[styles.blockValue, styles.good]}
            info={v.yearInfo(v.goodParts, 'good', '+', 'Столько это даст за год, если так будет и дальше.')}
          >
            ≈ +{perYear(v.goodAvg)} в год
          </YearInfo>
        ) : null
      }
    >
      {r.locked > 0 && r.lockedTouched === 0 ? <Line label={`✓ Отложенное не тронуто: 🔒 ${money(r.locked)}`} /> : null}
      {r.overLimits.length === 0 && r.saved !== null ? <Line label="✓ Лимиты категорий соблюдены" /> : null}
      {v.within ? (
        <>
          <Line
            label={
              r.unplannedShare > 0
                ? `✓ Вне плана в пределах доли: ${money(r.unplannedSpent)} из ${money(r.unplannedShare)}`
                : `✓ Вне плана: ${money(r.unplannedSpent)}`
            }
            info={v.unplannedInfo}
          />
          <OutsideSpending v={v} open={open} good />
        </>
      ) : null}
      {r.savedInPlan > 0 ? (
        <>
          <Line label="Сэкономлено в плане" value={plus(r.savedInPlan)} strong valueStyle={styles.good} />
          {r.underPlan.map((c) => (
            <CategoryLine
              key={String(c.id)}
              c={c}
              note={`план ${money(c.limit)}, факт ${money(c.spent)}`}
              value={plus(c.limit - c.spent)}
              valueStyle={styles.good}
            />
          ))}
        </>
      ) : null}
      {v.unpaid > 0 ? (
        <>
          <Line
            label="Платежи не оплачены — остались в бюджете"
            value={plus(v.unpaid)}
            strong
            valueStyle={styles.good}
          />
          {r.unpaid.map((c) => (
            <CategoryLine
              key={String(c.id)}
              c={c}
              note="нет операции за месяц"
              value={plus(c.limit)}
              valueStyle={styles.good}
            />
          ))}
          <Text style={styles.blockCaption}>В оценку за год не входят: платёж мог просто сдвинуться.</Text>
        </>
      ) : null}
      {v.better > 0 ? (
        <Line label="Отложено больше, чем месяцем раньше" value={plus(v.better)} strong valueStyle={styles.good} />
      ) : null}
    </ReportBlock>
  );
}

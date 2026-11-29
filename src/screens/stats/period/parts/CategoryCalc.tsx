import React from 'react';
import { Text } from 'react-native';
import { daysInMonth, shortRange } from '@/shared/lib/dateRange';
import { SPENDING_PATTERN } from '@/shared/lib/strings';
import type { CategoryNorm, NormPart, paceOf } from '@/stats/norms';
import type { PeriodView } from '../model/periodView';
import { RHYTHM_LEN } from '../model/periodText';
import Code from './Code';
import { paceName, paceStyle, styles } from './styles';

/** What CategoryInfo worked out: the limit's numbers over what it is checked. */
type Checked = {
  mtd: number;
  byMonth: boolean;
  byWindow: boolean;
  week: boolean;
  parts: NormPart[];
  spent: number;
  norm: number;
  pace: ReturnType<typeof paceOf>;
};

/** «Как посчитано»: the limit after the period, how the limit comes of the plan, the color's comparison. */
export default function CategoryCalc({ v, p, c }: { v: PeriodView; p: CategoryNorm; c: Checked }) {
  const { range, norms, monthIn, m } = v;
  const { mtd, byMonth, byWindow, week, parts, spent, norm, pace } = c;
  return (
    <>
      {p.effect && p.effect.after !== null && p.rhythm !== 'month' ? (
        <Text style={styles.infoText}>
          Лимит после периода — что осталось от плана на {monthIn} после трат с 1-го по{' '}
          {shortRange({ from: range.to, to: range.to })}, на оставшиеся дни:{' '}
          <Code>
            ({m(p.monthLimit)} − {m(mtd)}) / {daysInMonth(norms!.ym) - Number(range.to.slice(8, 10))} ×{' '}
            {RHYTHM_LEN[p.rhythm]} = {m(p.effect.after)}
          </Code>
          .
        </Text>
      ) : null}
      <Text style={styles.infoText}>
        Лимит считается из плана по тому, как вы тратите («{SPENDING_PATTERN[p.rhythm].title.toLowerCase()}», задаётся в
        плане)
        {byMonth ? (
          <>
            {' '}
            — весь план на {monthIn}: <Code>{m(p.monthLimit)}</Code>.
          </>
        ) : (
          <>
            {' '}
            — что осталось от плана месяца, делится на оставшиеся дни месяца и умножается на дни{' '}
            {byWindow ? (week ? 'недели' : 'двух недель') : 'периода'}: перерасход раньше в месяце уменьшает лимит,
            экономия увеличивает. Каждый месяц считается своим планом: <Code>{v.formula(parts)}</Code>.{v.noPlan(parts)}
          </>
        )}
      </Text>
      <Text style={styles.infoText}>
        Цвет:{' '}
        <Code>
          {m(spent)} {spent <= Math.round(norm) ? '≤' : '>'} {m(norm)}
        </Code>
        {pace === 'ok' ? null : (
          <>
            , с 1-го{' '}
            <Code>
              {m(mtd)} {mtd <= p.monthLimit ? '≤' : '>'} {m(p.monthLimit)}
            </Code>
          </>
        )}{' '}
        → <Text style={[styles.infoBold, paceStyle(pace)]}>{paceName(pace)}</Text>.
      </Text>
    </>
  );
}

import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import { categoryLabel } from '@/db/categories';
import type { Currency } from '@/db/fx';
import type { PlanAmountTarget } from '@/entities/plan';
import { plural } from '@/shared/lib/format';
import Masked from '@/shared/ui/Masked';
import type { ReportView } from '../model/reportView';
import { CategoryLine, Line } from './Lines';
import { styles } from './styles';

export type OutsideOpen = {
  currency: Currency;
  /** «＋ В план» of a category outside the plan (into the report's month) */
  onPlan: (t: PlanAmountTarget) => void;
  /** «Разметить»: the month's operations without a category */
  onSortOut: () => void;
};

/** The spending outside the plan: its share, what was spent, of all spending; its biggest categories with «＋ В план». */
export function OutsideSpending({ v, open, good }: { v: ReportView; open: OutsideOpen; good?: boolean }) {
  const { r, money, minus } = v;
  return (
    <>
      <Text style={styles.blockCaption}>
        {r.unplannedShare > 0
          ? `Доля ${money(r.unplannedShare)}, потрачено ${money(r.unplannedSpent)}`
          : `Потрачено ${money(r.unplannedSpent)}, доли на это нет`}
        {` · ${Math.round(r.unplannedOfSpending * 100)}% всех трат`}
        {r.review ? '. Если эти траты повторяются, их стоит запланировать' : ''}
      </Text>
      {/* within the share: its categories only when they are a lot (worth planning) */}
      {(good ? (r.review ? r.topUnplanned : []) : r.topUnplanned).map((c) => (
        <CategoryLine
          key={String(c.id)}
          c={c}
          note="без плана"
          value={good ? money(c.spent) : minus(c.spent)}
          valueStyle={good ? undefined : styles.bad}
          onPlan={() =>
            open.onPlan({
              category_id: c.id!,
              label: categoryLabel(c),
              limit_minor: 0,
              currency: open.currency,
              suggested_minor: Math.round(c.spent),
            })
          }
        />
      ))}
    </>
  );
}

/**
 * In «Что можно улучшить» past the limits: «Вне плана сверх доли» and what else kept money from being put aside —
 * operations without a category («Разметить»), «🔒 Взято из отложенного», less than the month before.
 */
export default function OutsideLines({ v, open }: { v: ReportView; open: OutsideOpen }) {
  const { r, money, minus } = v;
  return (
    <>
      {r.unplannedOver > 0 ? (
        <>
          <Line
            label="Вне плана сверх доли"
            value={minus(r.unplannedOver)}
            strong
            valueStyle={styles.bad}
            info={v.unplannedInfo}
          />
          <OutsideSpending v={v} open={open} />
        </>
      ) : null}
      {r.uncategorizedCount > 0 ? (
        <TouchableOpacity accessibilityRole="button" style={styles.lineRow} onPress={open.onSortOut}>
          <Text style={[styles.lineLabel, styles.lineStrong]}>
            Без категории: {r.uncategorizedCount} {plural(r.uncategorizedCount, ['операция', 'операции', 'операций'])}
          </Text>
          <Text style={styles.link}>Разметить</Text>
        </TouchableOpacity>
      ) : null}
      {r.lockedTouched > 0 ? (
        <Line
          label="🔒 Взято из отложенного"
          value={minus(r.lockedTouched)}
          strong
          valueStyle={styles.bad}
          info={`Отложено сразу ${money(r.locked)}. Тратить можно было бюджет минус отложенное: ${money(r.budget! - r.locked)}, потрачено ${money(r.spent)} — на ${money(r.lockedTouched)} больше, они взяты из отложенного.`}
        />
      ) : null}
      {v.worse > 0 ? (
        <Line label="Отложено меньше, чем месяцем раньше" value={minus(v.worse)} strong valueStyle={styles.bad} />
      ) : null}
      {r.saved !== null && r.couldSaveMore > 0 ? (
        <Text style={styles.blockCaption}>
          Без перерасхода отложили бы{' '}
          <Masked style={styles.blockCaption}>{money(Math.max(0, r.saved) + r.couldSaveMore)}</Masked>
        </Text>
      ) : null}
    </>
  );
}

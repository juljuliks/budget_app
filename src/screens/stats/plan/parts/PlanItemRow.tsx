import React from 'react';
import { Text, View } from 'react-native';
import { categoryLabel } from '@/db/categories';
import type { Currency } from '@/db/fx';
import type { PlanItem } from '@/db/plans';
import { formatWithCurrency } from '@/shared/lib/money';
import { normText, percentOf, PlanView } from '../model/planView';
import { regularNote } from '../model/regularNote';
import { dayKeyOf } from '@/shared/lib/dateRange';
import { KindIcon } from './PlanIcon';
import AmountRow from '@/shared/ui/AmountRow';
import { styles } from './styles';

type Props = {
  p: PlanView;
  item: PlanItem;
  ym: string;
  currency: Currency;
  hidden: boolean;
  toShown: (minor: number, from: Currency) => number | null;
  onOpen: () => void;
};

/**
 * After a row's amount, as in the stats: its share of the budget, " · 10%" (after `before`, e.g. "можно тратить · 10%");
 * "Скрыть суммы" — it alone, no dot.
 */
export function Share({ p, value, before }: { p: PlanView; value: number | null; before?: string }) {
  const share = p.shownBudget && value ? percentOf(value, p.shownBudget) || '0%' : '';
  const text = [before, share].filter(Boolean).join(' · ');
  return text ? <Text style={styles.amountOriginal}>{p.hidden ? text : ` · ${text}`}</Text> : null;
}

/**
 * A plan item: its kind's icon (a limit, a one-off payment), its note, the amount and its share under it; the whole
 * row opens its sheet (the amount, «Как тратите»; delete is in it).
 */
export function PlanItemRow({ p, item, ym, currency, hidden, toShown, onOpen }: Props) {
  // an amount in the screen's currency (its own one if there's no rate)
  const inShown = (minor: number, from: Currency) => {
    const c = from === currency ? minor : toShown(minor, from);
    return c === null ? formatWithCurrency(minor, from) : p.money(c);
  };
  const label = `${item.emoji || ''} ${item.name}`.trim();
  // a regular payment within the month ("каждый день · 31 × 5 ₾"), a one-off payment; a flexible item's amount per its
  // norm rhythm, e.g. "лимит ≈ 46 ₾ в неделю"
  const note = item.every
    ? regularNote(item, ym, dayKeyOf(new Date()))
    : item.kind === 'fixed'
      ? 'разовый платёж'
      : item.kind === 'limit' && !hidden
        ? normText(item, ym, currency)
        : '';
  return (
    <AmountRow
      onPress={onOpen}
      accessibilityLabel={`Изменить: ${categoryLabel(item)}`}
      icon={<KindIcon item={item} />}
      // the type is the section title, so just emoji + name here
      title={label}
      notes={note ? <Text style={styles.percent}>{note}</Text> : null}
      amount={
        item.limit_minor ? (
          <View style={styles.amountBox}>
            {/* "(200 $)" before an amount shown converted from another currency; "Скрыть суммы": the share only */}
            {hidden ? null : (
              <View style={styles.amountLine}>
                {item.converted_minor !== null && item.currency !== currency ? (
                  <Text style={[styles.amount, styles.amountForeign]}>
                    ({formatWithCurrency(item.limit_minor, item.currency)})
                  </Text>
                ) : null}
                <Text style={styles.amount}>
                  {item.converted_minor !== null
                    ? p.money(item.converted_minor)
                    : formatWithCurrency(item.limit_minor, item.currency)}
                </Text>
              </View>
            )}
            <Share p={p} value={item.converted_minor} />
          </View>
        ) : hidden ? null : (
          // carried over without an amount: last month's as a muted hint, in the app's currency
          <Text style={[styles.amount, styles.amountEmpty]}>
            {item.previous_minor ? `в прошлом месяце ${inShown(item.previous_minor, item.currency)}` : '0'}
          </Text>
        )
      }
    />
  );
}

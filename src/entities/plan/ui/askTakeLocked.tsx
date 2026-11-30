import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { Currency } from '@/db/fx';
import type { FundToCut } from '@/db/plans';
import { formatWithCurrency } from '@/shared/lib/money';
import { colors } from '@/shared/theme/theme';
import { sheetAlert } from '@/shared/ui/sheetAlert';
import { font, radius, space, weight } from '@/shared/theme/tokens';

/** What a plan amount past what is free takes: of 🔒, of the funds' contributions, and what is left over the budget. */
export type Took = { locked: number; funds: number; over: number };

/** The funds' cuts for `need`, the farthest first (as `funds` come): each one's contribution before and after. */
export function cutFunds(funds: FundToCut[], need: number): Array<FundToCut & { after: number }> {
  let left = need;
  const out: Array<FundToCut & { after: number }> = [];
  for (const f of funds) {
    if (left <= 0) break;
    const cut = Math.min(left, f.minor);
    left -= cut;
    out.push({ ...f, after: f.minor - cut });
  }
  return out;
}

/** The toast's end: «из 🔒 вычтено 60 ₾, из копилок — 40 ₾», «план больше бюджета на 140 ₾». */
export function tookText(t: Took, currency: Currency): string {
  const money = (minor: number) => formatWithCurrency(minor, currency);
  const parts = [
    t.locked > 0 ? `из 🔒 вычтено ${money(t.locked)}` : '',
    t.funds > 0 ? (t.locked > 0 ? `из копилок — ${money(t.funds)}` : `из копилок вычтено ${money(t.funds)}`) : '',
    t.over > 0 ? `план больше бюджета на ${money(t.over)}` : '',
  ];
  return parts.filter(Boolean).join(', ');
}

/**
 * A plan amount past what is free: "Вычесть из сбережений?" — first "🔒 Отложить сразу", then the funds' contributions
 * of the month (the farthest date first), what each becomes; not enough of them either — "Месяц уйдёт в минус": the plan
 * over its budget by the rest. `short`, `locked`, `funds` in the budget's `currency`; `onYes` gets what is taken.
 */
export function askTakeLocked({
  short,
  locked,
  funds = [],
  currency,
  adding,
  onYes,
}: {
  short: number;
  locked: number;
  funds?: FundToCut[];
  currency: Currency;
  adding: boolean;
  onYes: (took: Took) => void | Promise<void>;
}) {
  const money = (minor: number) => formatWithCurrency(minor, currency);
  const take = Math.min(short, locked);
  const cuts = cutFunds(funds, short - take);
  const fromFunds = cuts.reduce((a, c) => a + c.minor - c.after, 0);
  const over = short - take - fromFunds;
  const has = take + fromFunds;
  const rows = [
    ...(locked > 0 ? [{ key: 'locked', name: '🔒 Отложить сразу', was: locked, now: locked - take }] : []),
    ...cuts.map((c) => ({ key: `fund-${c.category_id}`, name: c.label, was: c.minor, now: c.after })),
  ];
  const text =
    over > 0
      ? `Свободного не хватает ${money(short)}${has > 0 ? `, в сбережениях и копилках — ${money(has)}` : ''}. План будет больше бюджета на ${money(over)}.`
      : fromFunds > 0
        ? `Свободного не хватает ${money(short)}${take > 0 ? `, в 🔒 — ${money(take)}` : ', в 🔒 ничего нет'}: ${money(fromFunds)} — из взносов копилок в этом месяце.`
        : `Свободного не хватает ${money(short)} — их можно взять из сбережений.`;
  const yes =
    over > 0
      ? adding
        ? 'Всё равно добавить'
        : 'Всё равно сохранить'
      : adding
        ? 'Вычесть и добавить'
        : 'Вычесть и сохранить';
  sheetAlert(
    over > 0 ? 'Месяц уйдёт в минус' : 'Вычесть из сбережений?',
    text,
    [
      { text: yes, onPress: () => onYes({ locked: take, funds: fromFunds, over }) },
      { text: 'Отмена', style: 'cancel' },
    ],
    undefined,
    rows.length
      ? () => (
          <View style={styles.card}>
            {rows.map((r) => (
              <View key={r.key} style={styles.row}>
                <Text style={styles.name}>{r.name}</Text>
                <Text style={styles.was}>{money(r.was)}</Text>
                <Text style={styles.now}>{money(r.now)}</Text>
                <Text style={styles.pct}>{`(−${Math.max(1, Math.round(((r.was - r.now) / r.was) * 100))}%)`}</Text>
              </View>
            ))}
          </View>
        )
      : undefined,
  );
}

const styles = StyleSheet.create({
  card: {
    gap: space[8],
    padding: space[14],
    borderRadius: radius.lg,
    backgroundColor: colors.savingsBg,
    marginBottom: space[12],
  },
  row: { flexDirection: 'row', alignItems: 'baseline', gap: space[6] },
  name: { flex: 1, fontSize: font.secondary, color: colors.text },
  was: { fontSize: font.meta, color: colors.muted, textDecorationLine: 'line-through' },
  now: { fontSize: font.secondary, fontWeight: weight.semibold, color: colors.text, fontVariant: ['tabular-nums'] },
  pct: { fontSize: font.secondary, color: colors.muted },
});

import React, { useRef } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { txCategoryLabel } from '@/db/categories';
import { isUnread, paymentPeriod, TransactionRow } from '@/db/transactions';
import Checkbox from '@/shared/ui/Checkbox';
import { formatAmount, formatTime, isIncome, periodText } from '@/shared/lib/format';
import { formatMoneyWithCurrency } from '@/shared/lib/money';
import { rowTitle } from '../model/title';
import { splitRow } from '../model/parts';
import { RepeatIcon, SplitIcon } from '@/shared/ui/icons';
import { colors } from '@/shared/theme/theme';
import { NO_CATEGORY } from '@/shared/lib/strings';
import { font, radius, space, weight } from '@/shared/theme/tokens';

/** The handlers get the row's operation: the list passes the same functions to every row, so a row redraws only when its own props change. */
type Props = {
  tx: TransactionRow;
  /** a tap: opens the operation, or while selecting toggles it */
  onPress: (tx: TransactionRow) => void;
  /** a long press: starts selecting several, with this one selected */
  onLongPress?: (tx: TransactionRow) => void;
  /** multi-select: checkbox in front */
  selectable?: boolean;
  selected?: boolean;
  /** several banks read: whose it is ("TBC", "BoG") before its category */
  bankLabel?: string;
};

/** One row of the transactions list: merchant (bold + blue dot when unread), category · time, amount. */
export default React.memo(TransactionItem);

function TransactionItem({ tx, onPress, onLongPress, selectable, selected, bankLabel }: Props) {
  // Android delivers a press when the finger lifts after a long press too: that one would unselect the row
  const longPressed = useRef(false);
  const unread = isUnread(tx);
  // new and categorized by a merchant rule, not by the user: worth a glance
  const auto = tx.seen_at === null && tx.category_source === 'rule';
  const category = txCategoryLabel(tx);
  // split: its categories; in a list of some categories, its parts in them
  const split = splitRow(tx);
  const repeats = paymentPeriod(tx);
  return (
    <TouchableOpacity
      accessibilityRole="button"
      style={[styles.row, selected && styles.rowSelected]}
      onPress={() => {
        if (longPressed.current) longPressed.current = false;
        else onPress(tx);
      }}
      onLongPress={
        onLongPress
          ? () => {
              longPressed.current = true;
              onLongPress(tx);
            }
          : undefined
      }
      onPressIn={() => {
        longPressed.current = false;
      }}
    >
      {selectable ? (
        <View style={styles.checkbox}>
          <Checkbox checked={!!selected} />
        </View>
      ) : null}
      <View style={styles.main}>
        <View style={styles.titleRow}>
          {unread ? <View style={styles.unreadDot} accessibilityLabel="Новая" /> : null}
          <Text style={[styles.merchant, unread && styles.merchantUnread]} numberOfLines={1}>
            {rowTitle(tx)}
          </Text>
          {bankLabel ? (
            <Text style={styles.bank} accessibilityLabel={`Банк: ${bankLabel}`}>
              {bankLabel}
            </Text>
          ) : null}
          {auto ? (
            <Text style={styles.auto} accessibilityLabel="Категория мерчанта, назначена автоматически">
              🤖 авто
            </Text>
          ) : null}
        </View>
        {tx.refund_settled_at ? (
          // a refund settled on its purchase earlier: it no longer counts by itself
          <Text style={styles.meta} numberOfLines={1}>
            ✓ учтён в покупке · {formatTime(tx.occurred_at)}
          </Text>
        ) : split ? (
          <View style={styles.inline}>
            <SplitIcon color={colors.muted} size={13} />
            <Text style={[styles.meta, styles.splitMeta]} numberOfLines={1}>
              {split.label}
            </Text>
            <Text style={[styles.meta, styles.splitTime]}> · {formatTime(tx.occurred_at)}</Text>
          </View>
        ) : category ? (
          <Text style={styles.meta} numberOfLines={1}>
            {category} · {formatTime(tx.occurred_at)}
          </Text>
        ) : (
          <View style={styles.inline}>
            <Text style={styles.badge}>{NO_CATEGORY}</Text>
            <Text style={styles.meta}> · {formatTime(tx.occurred_at)}</Text>
          </View>
        )}
      </View>
      <View style={styles.amountBox}>
        <Text style={[styles.amount, isIncome(tx.kind) && styles.income]}>
          {formatAmount(split?.amount_minor ?? tx.amount_minor, tx.currency, tx.kind)}
        </Text>
        {split?.part ? (
          <Text style={styles.whole}>из {formatMoneyWithCurrency(tx.amount_minor, tx.currency)}</Text>
        ) : null}
        {repeats ? (
          <View style={styles.inline}>
            <RepeatIcon color={colors.muted} size={12} />
            <Text style={styles.whole}> {periodText(repeats)}</Text>
          </View>
        ) : null}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space[16],
    paddingVertical: space[12],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  rowSelected: { backgroundColor: colors.accentBg },
  checkbox: { marginRight: space[12] },
  main: { flex: 1, marginRight: space[12] },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  unreadDot: { width: 8, height: 8, borderRadius: radius.xs, backgroundColor: colors.accent, marginRight: space[8] },
  merchant: { flexShrink: 1, fontSize: font.input, color: colors.text },
  merchantUnread: { fontWeight: weight.semibold },
  auto: {
    marginLeft: space[8],
    fontSize: font.micro,
    color: colors.accent,
    backgroundColor: colors.accentBg,
    paddingHorizontal: space[6],
    paddingVertical: space[1],
    borderRadius: radius.xs,
    overflow: 'hidden',
  },
  meta: { fontSize: font.meta, color: colors.muted, marginTop: space[2] },
  inline: { flexDirection: 'row', alignItems: 'center', marginTop: space[2] },
  badge: {
    fontSize: font.caption,
    color: colors.warn,
    backgroundColor: colors.warnBg,
    paddingHorizontal: space[6],
    paddingVertical: space[1],
    borderRadius: radius.xs,
    overflow: 'hidden',
  },
  splitMeta: { flexShrink: 1, marginTop: 0, marginLeft: space[4] },
  splitTime: { flexShrink: 0, marginTop: 0 },
  amountBox: { alignItems: 'flex-end' },
  amount: { fontSize: font.input, color: colors.text, fontVariant: ['tabular-nums'] },
  bank: {
    marginLeft: space[8],
    fontSize: font.micro,
    fontWeight: weight.bold,
    color: colors.muted,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: space[6],
    borderRadius: radius.xs,
    overflow: 'hidden',
  },
  whole: { fontSize: font.caption, color: colors.muted, marginTop: space[2], fontVariant: ['tabular-nums'] },
  income: { color: colors.income },
});

import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Loading from '@/shared/ui/Loading';
import { isUnread, TransactionRow } from '@/db/transactions';
import { useDisplayCurrency } from '@/shared/settings/displayCurrency';
import { CategoryPickerModal } from '@/entities/category';
import { confirmDeleteTransactions, markAllSeen } from '@/entities/transaction';
import { isFilterActive } from '@/features/operations-filters';
import { guardLeave } from '@/shared/navigation/leaveGuard';
import { openAddTransaction } from '@/shared/navigation/sheets';
import { openTransaction } from '@/shared/navigation/navigation';
import { useStableCallback } from '@/shared/lib/useStableCallback';
import { useFabOnScroll } from '@/shared/lib/useFabOnScroll';
import Fab from '@/shared/ui/Fab';
import { colors } from '@/shared/theme/theme';
import { Section, useDaySpent } from './model/listData';
import { useOperationsState } from './model/useOperationsState';
import BulkBar from './parts/BulkBar';
import FilterSheets from './parts/FilterSheets';
import OperationsHeader from './parts/OperationsHeader';
import OperationsList from './parts/OperationsList';
import { EMPTY, EMPTY_FILTERED } from './texts';
import { toastFailure } from '@/shared/ui/toast';
import { LOAD_FAILED, SAVE_FAILED } from '@/shared/lib/strings';

/**
 * The operations tab: the search and the filters, the list by day or grouped, selecting several, sorting out a
 * category being deleted (features/category-delete).
 */
export default function OperationsScreen() {
  const s = useOperationsState();
  const { groupBy, setGroupBy, sheet, setSheet, filters, list, route, sortOut, sel, bulk, listKey } = s;
  const { selected, selecting } = sel;

  const rows = list.rows;
  const active = filters.activeFilters(sortOut?.month ?? null);
  const fab = useFabOnScroll(listKey); // «＋»: hidden while scrolling down, back with a new list
  // "Отметить просмотренными (N)": the unread ones among the selected
  const unreadSelected = useMemo(
    () => rows.filter((r) => selected.has(r.id) && isUnread(r)).map((r) => r.id),
    [rows, selected],
  );
  const selectedRows = rows.filter((r) => selected.has(r.id));
  const currency = useDisplayCurrency();
  const daySpent = useDaySpent(list.sections, list.groups !== null, currency, list.viewRef.current.filter);
  // the rows' handlers, the same every render (the rows are memoized): a long press starts selecting (with this row),
  // while selecting a tap toggles, otherwise opens
  const onPressRow = useStableCallback((tx: TransactionRow) =>
    selecting ? sel.toggle(tx.id) : openTransaction(tx.id),
  );
  const onLongPressRow = useStableCallback((tx: TransactionRow) => sel.start(tx.id));
  // the section headers' (memoized too)
  const onToggleGroup = useStableCallback((section: Section) => {
    (section.group ? sel.toggleGroup(section.key) : sel.toggleGroup(section.key, section.dayStart)).catch(
      toastFailure(section.group ? 'select group' : 'select day', LOAD_FAILED),
    );
  });
  // the stats tab with this day picked
  const onOpenDay = useStableCallback((dayStart: number) =>
    guardLeave(() => route.tabNavigation.navigate('Stats', { day: dayStart, nonce: Date.now(), from: 'Transactions' })),
  );

  if (list.loading) {
    return (
      <Loading
        style={styles.center}
        failed={list.failed}
        onRetry={() => {
          list.reload(false).catch((e) => console.error('reload transactions failed', e));
        }}
      />
    );
  }

  return (
    <View style={styles.list}>
      <OperationsHeader s={s} active={active} empty={rows.length === 0} />

      <OperationsList
        listKey={listKey}
        sections={list.sections}
        selecting={selecting}
        selected={selected}
        groupIds={list.groupIds}
        daySpent={daySpent}
        currency={currency}
        onToggleGroup={onToggleGroup}
        onOpenDay={onOpenDay}
        onPressRow={onPressRow}
        onLongPressRow={selecting ? undefined : onLongPressRow}
        loadMore={list.loadMore}
        refreshing={list.refreshing}
        onRefresh={list.onRefresh}
        loadingMore={list.loadingMore}
        tallFooter={selecting}
        emptyText={isFilterActive(filters.filter) ? EMPTY_FILTERED : EMPTY}
        onScroll={fab.onScroll}
      />

      {selecting && selected.size > 0 ? (
        <BulkBar
          count={selected.size}
          unread={unreadSelected.length}
          onRead={() => {
            markAllSeen(unreadSelected).catch(toastFailure('mark seen', SAVE_FAILED));
          }}
          onCategory={() => bulk.setOpen(true)}
          onDelete={sortOut ? undefined : () => confirmDeleteTransactions(selectedRows, sel.clear)}
        />
      ) : null}
      {/* hidden while selecting (the actions bar), scrolling down */}
      {selecting || !fab.shown ? null : <Fab onPress={openAddTransaction} accessibilityLabel="Добавить операцию" />}

      <FilterSheets
        sheet={sheet}
        active={active}
        filters={filters}
        groupBy={groupBy}
        onGroupBy={setGroupBy}
        onClose={() => setSheet(null)}
      />
      <CategoryPickerModal
        visible={bulk.open}
        title={`Выбрано операций: ${selected.size}`}
        // a category created from here is applied to the selection right away
        transferFirst={selectedRows.length > 0 && selectedRows.every((r) => r.kind === 'transfer')}
        deposit={selectedRows.length > 0 && selectedRows.every((r) => r.kind === 'deposit')}
        allowNone
        onPick={(id) => {
          bulk.apply(id).catch(toastFailure('bulk category', SAVE_FAILED));
        }}
        onClose={() => bulk.setOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
});

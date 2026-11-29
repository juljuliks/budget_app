import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CardBalance } from '@/features/card-balance';
import { SortOutBanner } from '@/features/category-delete';
import { UnparsedBanner } from '@/features/message-templates';
import type { ActiveFilter } from '@/features/operations-filters';
import { PushAccessBanner } from '@/features/sms-import';
import { useSelectUsed } from '@/shared/settings/selectHint';
import { colors } from '@/shared/theme/theme';
import { font, space } from '@/shared/theme/tokens';
import SearchBar from '@/shared/ui/SearchBar';
import type { OperationsState } from '../model/useOperationsState';
import { SEARCH_PLACEHOLDER, SELECT_HINT } from '../texts';
import FiltersBar from './FiltersBar';
import SelectToolbar from './SelectToolbar';

type Props = { s: OperationsState; active: ActiveFilter[]; empty: boolean };

/** Over the list: the banners, the card's balance, the search, the filters, sorting out or the hint, selecting. */
export default function OperationsHeader({ s, active, empty }: Props) {
  const { filters, sortOut, sel } = s;
  const selectUsed = useSelectUsed();
  return (
    <View style={styles.header}>
      <PushAccessBanner />
      <UnparsedBanner />
      <CardBalance />
      <SearchBar value={filters.query} onChange={filters.setQuery} placeholder={SEARCH_PLACEHOLDER} />
      <FiltersBar
        categories={filters.categories.length}
        kinds={filters.kinds.length}
        banks={filters.banks.length}
        dated={filters.range !== null}
        unanswered={filters.filter.unanswered}
        groupBy={s.groupBy}
        categoryLocked={!!sortOut}
        applied={active.length}
        onOpen={s.setSheet}
        onReset={filters.resetExtra}
      >
        {sortOut ? (
          <SortOutBanner label={sortOut.label} remaining={s.so.remaining} onCancel={s.so.askLeave} />
        ) : // until selecting by a long press is used once
        !selectUsed && !sel.selecting && !empty ? (
          <Text style={styles.selectHint}>{SELECT_HINT}</Text>
        ) : null}
      </FiltersBar>
      {sel.selecting ? (
        <SelectToolbar
          count={sel.selected.size}
          allSelected={sel.allSelected}
          onToggleAll={sel.toggleSelectAll}
          onCancel={sortOut ? undefined : sel.clear}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // the banners and the card's balance: room under the header
  header: { paddingHorizontal: space[16], paddingTop: space[12], paddingBottom: space[4], backgroundColor: colors.bg },
  selectHint: { fontSize: font.meta, color: colors.muted, paddingBottom: space[6] },
});

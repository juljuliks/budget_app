// The tab's state, put together: the filters, the list, how it was opened, sorting out, the selection and what
// leaving the tab or a change of the data does to them.
import { useRef, useState } from 'react';
import { useSortOut } from '@/features/category-delete';
import { useTransactionFilters } from '@/features/operations-filters';
import type { DayRange } from '@/shared/lib/dateRange';
import { usePerfMark } from '@/shared/lib/usePerfMark';
import type { FilterSheet } from '../parts/FiltersBar';
import type { GroupBy } from './listData';
import { useBulkCategory } from './useBulkCategory';
import { useListRefresh } from './useListRefresh';
import { useOperationsList } from './useOperationsList';
import { useIncomingFilters, useOperationsRoute } from './useOperationsRoute';
import { useSelection } from './useSelection';
import { useTabLifecycle } from './useTabLifecycle';

export function useOperationsState() {
  // a view, not a filter: kept by "Сбросить все", back to by day when leaving the tab
  const [groupBy, setGroupBy] = useState<GroupBy>('day');
  const groupByRef = useRef(groupBy);
  groupByRef.current = groupBy;
  const [sheet, setSheet] = useState<FilterSheet | null>(null);
  const lockRef = useRef<DayRange | null>(null);
  const filters = useTransactionFilters(lockRef);
  const { query, categories, merchants, kinds, banks, range } = filters;
  const list = useOperationsList(filters.filterRef, groupByRef);
  usePerfMark('operations', !list.loading);
  const route = useOperationsRoute(filters.reset);
  const so = useSortOut<GroupBy>({
    incoming: route.params.sortOut,
    nonce: route.params.nonce,
    current: () => groupByRef.current,
    start: (id, month) => {
      filters.setOnly({ categories: [id], range: month });
      setGroupBy('merchant');
    },
    restore: setGroupBy,
    clear: () => {
      sel.clear();
      route.clearParams();
    },
    goBack: route.goBack,
  });
  const sortOut = so.sortOut;
  lockRef.current = sortOut?.month ?? null;
  const sel = useSelection(list, sortOut !== null);
  useIncomingFilters(route.params, filters.setOnly, so.drop);
  const bulk = useBulkCategory({ selected: sel.selected, sortOut, onMovedOut: list.markMovedOut, onDone: sel.clear });
  useTabLifecycle({
    tabNavigation: route.tabNavigation,
    from: route.from,
    sortingOut: sortOut !== null,
    askLeave: so.askLeave,
    selecting: sel.selecting && sortOut === null,
    endSelecting: sel.clear,
    resetOnLeave: () => {
      sel.clear();
      filters.reset();
      setGroupBy('day');
    },
  });

  useListRefresh({
    reload: list.reload,
    alsoRefresh: [filters.loadOptions, so.refreshRemaining],
    clearSelection: sel.clear,
    query,
    view: [categories, merchants, kinds, banks, range, filters.filter.unanswered, groupBy],
  });

  const listKey = JSON.stringify([
    query.trim(),
    categories,
    merchants,
    kinds,
    banks,
    range,
    filters.filter.unanswered,
    groupBy,
    list.remount,
  ]);
  return { groupBy, setGroupBy, sheet, setSheet, filters, list, route, so, sortOut, sel, bulk, listKey };
}

export type OperationsState = ReturnType<typeof useOperationsState>;

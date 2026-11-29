import React, { useState } from 'react';
import { SectionList, StyleSheet, Text, View } from 'react-native';
import { useStableCallback } from '@/shared/lib/useStableCallback';
import { CategoryPickerModal } from '@/entities/category';
import { openMerchant } from '@/shared/navigation/navigation';
import { FilterButton, OptionsSheet } from '@/features/operations-filters';
import SearchBar from '@/shared/ui/SearchBar';
import { NO_CATEGORY, SAVE_FAILED } from '@/shared/lib/strings';
import Button from '@/shared/ui/Button';
import { colors } from '@/shared/theme/theme';
import { useMerchantBulk } from './model/useMerchantBulk';
import { MIXED, useMerchants } from './model/useMerchants';
import MerchantRowView from './parts/MerchantRowView';
import SectionBand from './parts/SectionBand';
import { font, space } from '@/shared/theme/tokens';
import Empty from '@/shared/ui/Empty';
import Loading from '@/shared/ui/Loading';
import { toastFailure } from '@/shared/ui/toast';

/**
 * Merchants by their category: "Без категории" first (what needs a category), then the categories in the
 * categories' order; the most frequent merchants first. Tap opens the card; a long press selects several, to give
 * them one category or delete them.
 */
export default function MerchantsScreen() {
  const list = useMerchants();
  const { categories, catFilter, setCatFilter } = list;
  const bulk = useMerchantBulk(list.merchants, categories);
  const { selectMode, selected } = bulk;
  const [catSheetOpen, setCatSheetOpen] = useState(false);
  // the rows' handlers, the same every render (the rows are memoized)
  const onPressRow = useStableCallback((id: string) => {
    if (bulk.longPressed.current) {
      bulk.longPressed.current = false;
      return;
    }
    if (selectMode) bulk.toggle(id);
    else openMerchant(id);
  });
  const onLongPressRow = useStableCallback((id: string) => bulk.start(id));
  const onPressIn = useStableCallback(() => {
    bulk.longPressed.current = false;
  });

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <SearchBar value={list.query} onChange={list.setQuery} placeholder="Найти мерчанта" />
        <View style={styles.filters}>
          <FilterButton
            label="Категория"
            count={catFilter.length}
            active={catFilter.length > 0}
            onPress={() => setCatSheetOpen(true)}
          />
        </View>
        {selectMode ? (
          <View style={styles.selectBar}>
            <Text style={styles.selectLabel}>Выбрано: {selected.length}</Text>
            <Button variant="text" title="Отмена" onPress={bulk.done} />
          </View>
        ) : null}
      </View>

      <OptionsSheet
        visible={catSheetOpen}
        title="Категории"
        options={list.catOptions}
        selected={catFilter}
        onToggle={(k) => setCatFilter((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]))}
        onClear={() => setCatFilter([])}
        onClose={() => setCatSheetOpen(false)}
      />
      <SectionList
        sections={list.sections}
        keyExtractor={(m) => m.id}
        keyboardShouldPersistTaps="handled"
        stickySectionHeadersEnabled
        renderSectionHeader={({ section }) => (
          <SectionBand
            section={section}
            staleOpen={list.staleOpen}
            onToggleStale={() => list.setStaleOpen((o) => !o)}
          />
        )}
        renderItem={({ item, section }) => (
          <MerchantRowView
            m={item}
            category={
              section.stale
                ? ((item.mixed
                    ? MIXED
                    : item.category_id !== null
                      ? categories.get(item.category_id)?.label
                      : undefined) ?? NO_CATEGORY)
                : null
            }
            selecting={selectMode}
            selected={selected.includes(item.id)}
            // a long press starts selecting (with this one); while selecting a tap toggles, otherwise opens the card
            onPress={onPressRow}
            onLongPress={selectMode ? undefined : onLongPressRow}
            onPressIn={onPressIn}
          />
        )}
        ListEmptyComponent={
          list.loaded ? (
            <Empty>{list.filtering ? 'Не найдено.' : 'Мерчанты появятся после первых покупок.'}</Empty>
          ) : (
            <Loading failed={list.failed} onRetry={list.load} />
          )
        }
        ListFooterComponent={<View style={styles.footer} />}
      />

      {selectMode ? (
        <View style={styles.bottomBar}>
          {selected.length === 0 ? null : (
            <View style={styles.bottomActions}>
              <Button
                title={`Категория (${selected.length})`}
                onPress={() => bulk.setPickOpen(true)}
                style={styles.bottomButton}
              />
              <Button
                title={`Удалить (${selected.length})`}
                danger
                onPress={bulk.confirmDelete}
                style={styles.bottomButton}
              />
            </View>
          )}
        </View>
      ) : null}

      <CategoryPickerModal
        visible={bulk.pickOpen}
        title={`Категория для мерчантов (${selected.length})`}
        onPick={(id) => {
          bulk.pickCategory(id).catch(toastFailure('merchants category', SAVE_FAILED));
        }}
        onClose={() => bulk.setPickOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  // room under the search: the first section band doesn't stick to it
  header: { paddingHorizontal: space[16], paddingTop: space[12], paddingBottom: space[12], gap: space[8] },
  filters: { flexDirection: 'row', gap: space[8] },
  selectBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: space[8] },
  selectLabel: { fontSize: font.body, color: colors.text },
  footer: { height: 88 },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: space[12],
    backgroundColor: colors.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  bottomActions: { flexDirection: 'row', gap: space[10] },
  bottomButton: { flex: 1 },
});

import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { NO_SECTION } from '@/shared/lib/strings';
import { SectionList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Category, isSystemCategory, listCategories } from '@/db/categories';
import { categoryColors } from '@/db/colors';
import { listCategoryTypes } from '@/db/categoryTypes';
import type { RootStackParamList } from '@/shared/navigation/navigation';
import { formStyles } from '@/shared/theme/formStyles';
import { colors } from '@/shared/theme/theme';
import { CreateButton } from '@/shared/ui/PlusButton';
import { FIND_CATEGORY, matchesQuery } from '@/entities/category';
import NewCategorySheet from './parts/NewCategorySheet';
import { openCategoryTypes } from '@/shared/navigation/sheets';
import { openCategory } from '@/shared/navigation/navigation';
import { onTransactionsChanged } from '@/domain/events';
import Checkbox from '@/shared/ui/Checkbox';
import SearchBar from '@/shared/ui/SearchBar';
import { MergeCategoriesSheet } from '@/features/category-merge';
import Button from '@/shared/ui/Button';

import { font, layout, radius, space, weight } from '@/shared/theme/tokens';
import Empty from '@/shared/ui/Empty';
import Loading from '@/shared/ui/Loading';
import { useLoadFailed } from '@/shared/lib/useLoadFailed';

type Props = NativeStackScreenProps<RootStackParamList, 'Categories'>;

/** All live categories grouped by type: a tap opens one, a long press picks several to merge. */
export default function CategoriesScreen({ navigation }: Props) {
  // null: not loaded yet (no "Категорий нет…" before the list comes)
  const [cats, setCats] = useState<Category[] | null>(null);
  const { failed, started, fail } = useLoadFailed('load categories');
  const [colorOf, setColorOf] = useState<Map<number, string>>(new Map());
  const [types, setTypes] = useState<string[]>([]);
  // "+": a new category's sheet; an existing one is a page over this one
  const [creating, setCreating] = useState(false);
  // picked to merge, in the order picked (the first is merged into); empty = not picking
  const [picked, setPicked] = useState<number[]>([]);
  const [query, setQuery] = useState('');
  const [merging, setMerging] = useState<number[]>([]);
  const picking = picked.length > 0;
  // the "Разделы" row's height: the picking toolbar in its place takes the same
  const [headerHeight, setHeaderHeight] = useState(0);
  // a system category ("Пополнение счёта", "Между своими картами") can't be merged
  const pick = (c: Category) => {
    if (isSystemCategory(c)) return;
    setPicked((p) => (p.includes(c.id) ? p.filter((id) => id !== c.id) : [...p, c.id]));
  };

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => <CreateButton onPress={() => setCreating(true)} accessibilityLabel="Новая категория" />,
    });
  }, [navigation]);

  const load = useCallback(() => {
    started();
    Promise.all([listCategories(), categoryColors(), listCategoryTypes()])
      .then(([c, colorMap, t]) => {
        setCats(c);
        setColorOf(colorMap);
        setTypes(t.map((x) => x.name));
      })
      .catch(fail);
  }, [started, fail]);
  useFocusEffect(load);
  // a category deleted / a section edited in a sheet over this page
  useEffect(() => onTransactionsChanged(load), [load]);

  // listCategories is ordered by type, so consecutive runs form the sections; a search hides the empty ones
  const sections: Array<{ title: string; data: Category[] }> = [];
  for (const item of (cats ?? []).filter((c) => matchesQuery(c.name, query))) {
    const title = item.type_name ?? NO_SECTION;
    if (sections.length === 0 || sections[sections.length - 1].title !== title) sections.push({ title, data: [] });
    sections[sections.length - 1].data.push(item);
  }

  return (
    <View style={styles.screen}>
      <SectionList
        style={styles.list}
        // room under the last rows for the merge button over them, from the first pick (no jump when it appears)
        contentContainerStyle={picking ? styles.pickingContent : undefined}
        sections={sections}
        keyExtractor={(c) => String(c.id)}
        renderSectionHeader={({ section }) => <Text style={formStyles.sectionHeader}>{section.title}</Text>}
        renderItem={({ item }) => (
          // like the merchants: the row opens the category in a sheet (name, section, color, operations, deleting)
          // picking: a tap picks / unpicks
          <TouchableOpacity
            style={styles.row}
            onPress={() => (picking ? pick(item) : openCategory(item.id))}
            onLongPress={() => pick(item)}
            accessibilityRole="button"
            accessibilityState={
              picking ? { selected: picked.includes(item.id), disabled: isSystemCategory(item) } : undefined
            }
          >
            {picking ? (
              <View style={[styles.check, isSystemCategory(item) && styles.off]}>
                <Checkbox checked={picked.includes(item.id)} size={20} />
              </View>
            ) : null}
            <View style={[styles.dot, { backgroundColor: colorOf.get(item.id) ?? colors.border }]} />
            <Text style={styles.name} numberOfLines={1}>
              {`${item.emoji || ''} ${item.name}`.trim()}
            </Text>
            {/* hidden, not removed, while picking: the "›" sets the row's height, the rows would shrink and the list jump */}
            <Text style={[styles.chevron, picking && styles.invisible]}>›</Text>
          </TouchableOpacity>
        )}
        ListHeaderComponent={
          <CategoriesHeader
            picking={picking}
            headerHeight={headerHeight}
            picked={picked.length}
            types={types}
            query={query}
            onQuery={setQuery}
            onLayout={setHeaderHeight}
            onCancel={() => setPicked([])}
          />
        }
        ListEmptyComponent={
          cats === null ? (
            <Loading failed={failed} onRetry={load} />
          ) : (
            <Empty>{cats.length === 0 ? 'Категорий нет. Нажмите «Создать».' : 'Не найдено.'}</Empty>
          )
        }
      />
      <NewCategorySheet visible={creating} onClose={() => setCreating(false)} onSaved={load} />
      {picked.length > 1 ? (
        <View style={styles.bottomBar}>
          <Button title={`Объединить (${picked.length})`} onPress={() => setMerging(picked)} />
        </View>
      ) : null}
      <MergeCategoriesSheet
        ids={merging}
        onClose={() => setMerging([])}
        onMerged={() => {
          setMerging([]);
          setPicked([]);
          load();
        }}
      />
    </View>
  );
}

/** "Разделы" (or the merge toolbar in its place) and the search under it. */
function CategoriesHeader({
  picking,
  headerHeight,
  picked,
  types,
  query,
  onQuery,
  onLayout,
  onCancel,
}: {
  picking: boolean;
  headerHeight: number;
  picked: number;
  types: string[];
  query: string;
  onQuery: (q: string) => void;
  onLayout: (height: number) => void;
  onCancel: () => void;
}) {
  return (
    <View>
      {picking ? (
        // as tall as the "Разделы" row it replaces (measured): a shorter header moved the list up
        <View style={[styles.toolbar, headerHeight ? { height: headerHeight } : null]}>
          <Text style={[styles.pickLabel, styles.flex]}>Выбрано: {picked}</Text>
          <Button variant="text" title="Отмена" muted onPress={onCancel} />
        </View>
      ) : (
        <TouchableOpacity
          style={styles.typesRow}
          onPress={openCategoryTypes}
          accessibilityRole="button"
          onLayout={(e) => onLayout(e.nativeEvent.layout.height)}
        >
          <View style={styles.flex}>
            <Text style={styles.typesTitle}>Разделы</Text>
            <Text style={styles.typesNote} numberOfLines={1}>
              {types.length ? types.join(', ') : 'Разделы объединяют категории и задают им цвета'}
            </Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </TouchableOpacity>
      )}
      <View style={styles.search}>
        <SearchBar value={query} onChange={onQuery} placeholder={FIND_CATEGORY} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, backgroundColor: colors.bg },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: space[16],
    paddingRight: space[8],
    paddingVertical: space[10],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  dot: { width: 10, height: 10, borderRadius: radius.pill, marginRight: space[10] },
  name: { flex: 1, fontSize: font.input, color: colors.text },
  typesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space[16],
    paddingVertical: space[14],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  flex: { flex: 1 },
  typesTitle: { fontSize: font.input, color: colors.text, fontWeight: weight.semibold },
  typesNote: { fontSize: font.meta, color: colors.muted, marginTop: space[2] },
  search: { paddingHorizontal: space[16], paddingTop: space[12], paddingBottom: space[4] },
  chevron: { fontSize: font.headline, color: colors.muted, marginLeft: space[8] },
  check: { marginRight: space[10] },
  off: { opacity: 0.35 },
  invisible: { opacity: 0 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[16],
    paddingHorizontal: space[16],
    paddingVertical: space[14],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  pickLabel: { fontSize: font.body, color: colors.text },
  screen: { flex: 1, backgroundColor: colors.bg },
  pickingContent: { paddingBottom: layout.fabClearance },
  // fixed over the bottom of the list: its showing doesn't resize the list (that moved the scroll)
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: space[16],
    paddingTop: space[12],
    paddingBottom: space[16],
    backgroundColor: colors.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
});

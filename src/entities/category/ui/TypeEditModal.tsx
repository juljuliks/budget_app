import React, { useState } from 'react';
import { useWatch } from 'react-hook-form';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CategoryType, findCategoryTypeByName } from '@/db/categoryTypes';
import {
  colorFromHue,
  distinctHue,
  freePalettes,
  isCustomPalette,
  PALETTES,
  paletteShades,
  typePalette,
} from '@/domain/colors';
import { saveCategoryType } from '../model/commands';
import { AutoButton, PaletteStrip } from '@/shared/ui/ColorSwatches';
import { formStyles } from '@/shared/theme/formStyles';
import ColorPickerSheet from '@/shared/ui/ColorPickerSheet';
import TextInputModal, { setField } from '@/shared/ui/TextInputModal';
import { useLoadedForm } from '@/shared/ui/form';
import { colors } from '@/shared/theme/theme';
import { toast } from '@/shared/ui/toast';
import { font, radius, space, weight } from '@/shared/theme/tokens';

type Props = {
  visible: boolean;
  /** undefined = create a type */
  type?: CategoryType;
  /** all types, in display order (palettes other types use are not offered) */
  types: CategoryType[];
  onClose: () => void;
  /** after saving, with the type's id (a new one is selected by the category editor) */
  onSaved: (id: number) => void;
};

/**
 * Create / edit a category type: its name and its palette — a preset (only those no other type has) or one of
 * the user's own, built from a hue (picked on the rainbow bar or generated away from the colors in use).
 */
export default function TypeEditModal({ visible, type, types, onClose, onSaved }: Props) {
  const others = types.filter((t) => t.id !== type?.id);
  const presets = freePalettes(types, type?.id ?? -1);
  // the palette it shows now: its own, or (none) the shades by its place
  const place = types.findIndex((t) => t.id === type?.id);
  const shown = type ? typePalette(type, place) : null;

  // the name and the palette: an existing type's saved ones, a new one starts with the first free preset
  const form = useLoadedForm<{ value: string; palette: string }>(
    visible
      ? {
          value: type?.name ?? '',
          palette: shown ?? presets[0],
        }
      : null,
    visible,
  );
  const palette = useWatch({ control: form.control, name: 'palette' }) ?? presets[0];
  const setPalette = (p: string) => setField(form, 'palette', p);

  async function save(name: string): Promise<string | null> {
    if (await findCategoryTypeByName(name, type?.id)) return 'Такой раздел уже есть';
    // one without a palette of its own (the shades by its place) keeps none unless another is picked
    const picked = form.getValues('palette');
    const own = type && !type.palette && picked === shown ? null : picked;
    const id = await saveCategoryType(type?.id, name, own);
    toast(type ? `Раздел «${name}» сохранён` : `Раздел «${name}» создан`);
    onSaved(id);
    return null;
  }

  function randomPalette() {
    // away from the base colors of the palettes the other types use
    setPalette(
      colorFromHue(
        distinctHue(
          others.map((t, i) => paletteShades(typePalette(t, i))[0]),
          palette,
        ),
      ),
    );
  }

  const custom = isCustomPalette(palette);
  // "Авто", 4 palettes and "+": two rows of three. Its own palette takes the first place; a selected preset further
  // down the list takes the last one (the order stays put while picking among the shown ones)
  const SHOWN = 4;
  const first = presets.slice(0, custom ? SHOWN - 1 : SHOWN);
  const shownPresets =
    !custom && presets.includes(palette) && !first.includes(palette)
      ? [...first.slice(0, SHOWN - 1), palette as (typeof presets)[number]]
      : first;
  const [pickerOpen, setPickerOpen] = useState(false);

  return (
    <TextInputModal
      visible={visible}
      title={type ? 'Раздел' : 'Новый раздел'}
      form={form}
      placeholder="Например, Хобби"
      submitLabel={type ? 'Сохранить' : 'Создать'}
      onSubmit={save}
      onClose={onClose}
    >
      <Text style={formStyles.label}>Цвета</Text>
      <View style={styles.presets}>
        {/* "Авто": a generated palette (another one on each press), away from the other types' colors */}
        <AutoButton onPress={randomPalette} style={styles.autoTile} accessibilityLabel="Палитра автоматически" />
        {/* a palette of its own ("Авто" or the "+" picker): first among the offered ones, selected */}
        {custom ? (
          <View
            style={[styles.preset, styles.selected]}
            accessibilityLabel="Своя палитра"
            accessibilityState={{ selected: true }}
          >
            <PaletteStrip shades={paletteShades(palette)} size={11} />
          </View>
        ) : null}
        {shownPresets.map((k) => (
          <TouchableOpacity
            accessibilityRole="button"
            key={k}
            style={[styles.preset, palette === k && styles.selected]}
            onPress={() => setPalette(k)}
            accessibilityLabel={`Палитра ${PALETTES[k].label}`}
            accessibilityState={{ selected: palette === k }}
          >
            <PaletteStrip shades={PALETTES[k].shades} size={11} />
          </TouchableOpacity>
        ))}
        {/* "+": a palette of one's own, from a base color picked in the color picker (the shades follow) */}
        {/* eslint-disable-next-line app/text-button -- a tile among the palettes, as they look */}
        <TouchableOpacity
          style={[styles.preset, styles.createTile]}
          onPress={() => setPickerOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Создать палитру"
        >
          <Text style={styles.createText} numberOfLines={1}>
            ＋ Создать
          </Text>
        </TouchableOpacity>
      </View>
      <ColorPickerSheet
        visible={pickerOpen}
        title="Своя палитра"
        value={custom ? palette : null}
        onPick={setPalette}
        onClose={() => setPickerOpen(false)}
      />
    </TextInputModal>
  );
}

const styles = StyleSheet.create({
  // three in a row
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: space[6] },
  preset: {
    width: '31.5%',
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: colors.surface,
  },
  autoTile: { width: '31.5%' },
  selected: { borderColor: colors.accent },
  // a palette tile's size, its border in the accent
  createTile: { borderColor: colors.accent, borderWidth: 1, backgroundColor: colors.bg, paddingHorizontal: space[6] },
  createText: { fontSize: font.secondary, fontWeight: weight.semibold, color: colors.accent },
});

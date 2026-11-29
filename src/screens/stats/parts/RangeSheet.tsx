import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { DayRange, periodLabel } from '@/shared/lib/dateRange';
import { colors } from '@/shared/theme/theme';
import { font, space } from '@/shared/theme/tokens';
import BottomSheet from '@/shared/ui/BottomSheet';
import { SheetActions } from '@/shared/ui/Button';
import RangeCalendar from '@/shared/ui/RangeCalendar';

type Props = { visible: boolean; value: DayRange | null; onApply: (range: DayRange) => void; onClose: () => void };

/** "Свой период": the transactions' range calendar in a sheet, opened on the range shown. */
export default function RangeSheet({ visible, value, onApply, onClose }: Props) {
  const [draft, setDraft] = useState<DayRange | null>(null);
  useEffect(() => {
    if (visible) setDraft(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the shown range taken when it opens
  }, [visible]);
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Свой период">
      <View style={styles.sheet}>
        <Text style={styles.sheetHint}>{draft ? periodLabel('custom', draft) : 'Выберите день или период'}</Text>
        <RangeCalendar value={draft} onChange={setDraft} />
        <SheetActions
          submit={{
            title: 'Показать',
            onPress: () => {
              if (draft) onApply(draft);
            },
            disabled: !draft,
          }}
          onCancel={onClose}
        />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheet: { paddingHorizontal: space[16] },
  sheetHint: { fontSize: font.secondary, color: colors.muted, marginBottom: space[8], paddingHorizontal: space[4] },
});

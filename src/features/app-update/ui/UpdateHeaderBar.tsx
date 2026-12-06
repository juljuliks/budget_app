import React, { useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import Meter from '@/shared/ui/Meter';
import { colors } from '@/shared/theme/theme';
import { onUpdateState, updateState } from '../model/update';
import { downloading } from '../texts';

/** the size isn't known yet: a sliver, so the bar is seen at once */
const UNKNOWN = 0.03;

/**
 * Under the tabs' headers while the update downloads («Обновить» in the toast or in «Настройки»): a thin bar filling up
 * as it goes; nothing otherwise.
 */
export default function UpdateHeaderBar() {
  const { progress } = useSyncExternalStore(onUpdateState, updateState);
  if (progress == null) return null;
  return (
    <View
      style={styles.bar}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={downloading(progress)}
      accessibilityValue={progress >= 0 ? { min: 0, max: 100, now: progress } : undefined}
    >
      <Meter ratio={progress >= 0 ? progress / 100 : UNKNOWN} height={3} marginTop={0} color={colors.accent} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});

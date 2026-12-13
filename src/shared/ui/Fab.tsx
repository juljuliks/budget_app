import React from 'react';
import { StyleSheet } from 'react-native';
import PlusButton from './PlusButton';
import { space } from '../theme/tokens';

type Props = {
  onPress: () => void;
  accessibilityLabel: string;
  /** a page with no tab bar under it (edge-to-edge): the system's navigation bar's height, kept clear */
  inset?: number;
};

/** The floating "+" pinned to the bottom right corner: the app's PlusButton, 48 across; always shown. */
export default function Fab({ onPress, accessibilityLabel, inset = 0 }: Props) {
  return (
    <PlusButton
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      size={48}
      style={[styles.fab, { bottom: space[16] + inset }]}
    />
  );
}

const styles = StyleSheet.create({
  fab: { position: 'absolute', right: space[16], elevation: 4 },
});

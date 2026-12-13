import React, { useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Button from '@/shared/ui/Button';
import { CloseIcon, LockIcon } from '@/shared/ui/icons';
import { colors } from '@/shared/theme/theme';
import Keypad from './Keypad';
import { MAX_PIN, MIN_PIN, NEXT } from '../texts';
import { font, radius, space, weight } from '@/shared/theme/tokens';

export type PinScreenProps = {
  /** a window's name, with ✕ (cancel); none: the lock screen (the lock icon, no way around) */
  title?: string;
  heading: string;
  hint?: string;
  /** the PIN's length, checked once typed; null: a new one, 4–6 digits and "Дальше" */
  length: number | null;
  error?: string;
  disabled?: boolean;
  /** changes → the digits typed are cleared */
  resetKey: number;
  onSubmit: (pin: string) => void;
  onCancel?: () => void;
  onBiometric?: () => void;
  /** a link between the dots and the keypad: "Придумать заново", "Забыли PIN-код?" */
  link?: { title: string; onPress: () => void };
};

/** A full-screen window for the PIN: over every sheet (a Modal shown later is on top). */
export default function PinScreen({ visible, ...p }: PinScreenProps & { visible: boolean }) {
  const [pin, setPinText] = useState('');
  // edge-to-edge: the window is under the status bar and over the navigation bar
  const insets = useSafeAreaInsets();
  useEffect(() => {
    setPinText('');
  }, [p.resetKey, p.heading, visible]);

  const type = (d: string) => {
    if (pin.length >= (p.length ?? MAX_PIN)) return;
    const next = pin + d;
    setPinText(next);
    if (p.length !== null && next.length === p.length) p.onSubmit(next);
  };
  const dots = Math.max(p.length ?? MIN_PIN, pin.length);

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={() => p.onCancel?.()} statusBarTranslucent>
      <View style={[styles.screen, { paddingTop: insets.top }]} testID={visible ? 'open-pin' : undefined}>
        {p.title ? (
          <View style={styles.header}>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={p.onCancel}
              hitSlop={10}
              style={styles.close}
              accessibilityLabel="Отмена"
            >
              <CloseIcon color={colors.text} />
            </TouchableOpacity>
            <Text style={styles.title}>{p.title}</Text>
          </View>
        ) : (
          <View style={styles.badge}>
            <LockIcon color={colors.accent} size={30} />
          </View>
        )}
        <View style={styles.body}>
          <Text style={styles.heading}>{p.heading}</Text>
          {p.hint ? <Text style={styles.hint}>{p.hint}</Text> : null}
          <View style={styles.dots} accessibilityLabel={`Введено цифр: ${pin.length}`}>
            {Array.from({ length: dots }, (_, i) => (
              <View key={i} style={[styles.dot, i < pin.length && styles.dotOn]} />
            ))}
          </View>
          <Text style={styles.error}>{p.error ?? ''}</Text>
          <View style={styles.linkArea}>
            {p.link ? (
              <Button variant="text" title={p.link.title} onPress={p.link.onPress} style={styles.link} />
            ) : null}
          </View>
        </View>
        <Keypad
          onDigit={type}
          onErase={() => setPinText(pin.slice(0, -1))}
          onBiometric={p.onBiometric}
          disabled={p.disabled}
        />
        <View style={[styles.footer, { paddingBottom: space[32] + insets.bottom }]}>
          {p.length === null ? (
            <Button title={NEXT} onPress={() => p.onSubmit(pin)} disabled={pin.length < MIN_PIN} />
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    paddingHorizontal: space[12],
    paddingVertical: space[10],
  },
  close: { padding: space[8] },
  title: { fontSize: font.input, fontWeight: weight.semibold, color: colors.text },
  badge: {
    alignSelf: 'center',
    marginTop: space[48],
    width: 64,
    height: 64,
    borderRadius: radius.xl,
    backgroundColor: colors.accentBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1, alignItems: 'center', paddingTop: space[32], paddingHorizontal: space[24], gap: space[14] },
  heading: { fontSize: font.heading, fontWeight: weight.semibold, color: colors.text },
  hint: { fontSize: font.secondary, color: colors.muted, textAlign: 'center' },
  dots: { flexDirection: 'row', gap: space[14], height: 24, alignItems: 'center' },
  dot: { width: 14, height: 14, borderRadius: radius.pill, borderWidth: 2, borderColor: colors.faint },
  dotOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  error: { fontSize: font.secondary, color: colors.danger, textAlign: 'center', minHeight: 20 },
  // «Забыли PIN-код?», «Придумать заново»: halfway between the dots and the keypad, under the dots' middle
  linkArea: { flex: 1, justifyContent: 'center' },
  // a text button lines up left otherwise
  link: { alignSelf: 'center' },
  footer: { paddingHorizontal: space[16], paddingTop: space[12], paddingBottom: space[32], minHeight: 76 },
});

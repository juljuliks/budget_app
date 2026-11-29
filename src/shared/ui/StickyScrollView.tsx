import React, { useCallback, useRef } from 'react';
import { ScrollView, ScrollViewProps, StyleProp, StyleSheet, TouchableOpacity, View, ViewStyle } from 'react-native';
import { ScrollLockContext } from './scrollLock';

/**
 * A section's header that stays on top while its section scrolls under it (in a StickyScrollView): the title left,
 * the totals right, centred. ScrollView moves a sticky child's style to its own wrapper (the band: background,
 * padding, margins) and gives the child just a fill, so the row is laid out by an inner view.
 */
export function SectionHeader({
  style,
  children,
  onLongPress,
}: {
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  onLongPress?: () => void;
}) {
  return (
    <View style={style}>
      {onLongPress ? (
        <TouchableOpacity accessibilityRole="button" style={styles.row} onLongPress={onLongPress} activeOpacity={1}>
          {children}
        </TouchableOpacity>
      ) : (
        <View style={styles.row}>{children}</View>
      )}
    </View>
  );
}

/** The children as one flat list: fragments opened (keys prefixed by theirs, so sections' rows stay apart). */
function flatten(children: React.ReactNode, prefix = ''): React.ReactElement[] {
  const out: React.ReactElement[] = [];
  React.Children.toArray(children).forEach((child) => {
    if (!React.isValidElement(child)) return;
    const key = `${prefix}${child.key ?? ''}`;
    if (child.type === React.Fragment)
      out.push(...flatten((child.props as { children?: React.ReactNode }).children, `${key}/`));
    else out.push(React.cloneElement(child, { key }));
  });
  return out;
}

/**
 * A ScrollView whose SectionHeaders stick to the top, as the operations' day headers do. The headers may sit in
 * fragments (a section as <>header, rows</>): ScrollView only sticks its direct children, so those are opened.
 */
export default function StickyScrollView({ children, ...props }: ScrollViewProps) {
  const items = flatten(children);
  const sticky = items.flatMap((c, i) => (c.type === SectionHeader ? [i] : []));
  const ref = useRef<React.ComponentRef<typeof ScrollView>>(null);
  // a row's long press holds the finger (PressMenu): no scrolling meanwhile, without re-rendering the rows
  const lock = useCallback(
    (on: boolean) => ref.current?.setNativeProps({ scrollEnabled: !on && props.scrollEnabled !== false }),
    [props.scrollEnabled],
  );
  return (
    <ScrollLockContext.Provider value={lock}>
      <ScrollView ref={ref} {...props} stickyHeaderIndices={sticky}>
        {items}
      </ScrollView>
    </ScrollLockContext.Provider>
  );
}

const styles = StyleSheet.create({
  row: { flexGrow: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});

import React, { useState } from 'react';
import { LayoutChangeEvent, Text, TouchableOpacity, View } from 'react-native';
import { shortRange } from '@/shared/lib/dateRange';
import { markIcons, ShownMark } from '../model/monthPace';
import { markStyles as s } from './markStyles';

/** a badge's width */
const BADGE = 30;
/** a part's icons in a column up from its stem: each next this much higher, over the one below */
const STEP = 18;
/** its stem down to the bar */
const STEM = 6;
/** at most this many icons in a part (the largest sums); its other payments — «+N» over them */
const MAX_ICONS = 3;
export const MARK_STATUS = { paid: 'оплачен', missed: 'не оплачен', ahead: 'впереди' } as const;

/** centred on its place; at the bar's ends kept inside it */
const edge = (at: number, width: number) => ({
  marginLeft: width ? Math.min(Math.max(-BADGE / 2, -at * width), (1 - at) * width - BADGE) : -BADGE / 2,
});

type Props = {
  /** the parts of the month with payments (segmentMarks), their places on the bar */
  marks: ShownMark[];
  /** the mark tapped (its key): outlined */
  picked?: string | null;
  /** a tap on a mark: its payments named under the bar (MarkInfo); the same one again — null */
  onPick?: (m: ShownMark | null) => void;
  /** a touch on the marks (not a tap outside them: that lets the mark go) */
  onTouchInside?: () => void;
};

/**
 * Over the month's bar, its payments with a day by part of the month (≈ 3 days, segmentMarks): a stem in the part's
 * middle and its icons in a column up from it — an icon per category (a category's several payments, e.g. the
 * subscriptions, — one icon with their count), the largest sums nearest the stem, at most MAX_ICONS and «+N» over them.
 * Only what was paid (MonthTotal): the ones not paid are named under the bar. A tap names its payments under the bar.
 */
export default function BarMarks({ marks, picked, onPick, onTouchInside }: Props) {
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const parts = marks.map((m) => ({ m, ...markIcons(m.members, MAX_ICONS) }));
  // as tall as the tallest column
  const rows = Math.max(1, ...parts.map((p) => p.icons.length + (p.rest ? 1 : 0)));
  const column = BADGE - 2 + (rows - 1) * STEP;
  return (
    <View style={[s.row, { height: column + STEM + 2 }]} onLayout={onLayout} onTouchStart={onTouchInside}>
      {parts.map(({ m, icons, rest }) => {
        const day = shortRange({ from: m.day, to: m.day });
        const on = m.key === picked;
        // from the stem up: the icons, then «+N»
        const up = (n: number) => ({ bottom: n * STEP });
        return (
          <TouchableOpacity
            key={m.key}
            style={[s.mark, { left: `${Math.min(1, m.at) * 100}%`, width: BADGE }, edge(m.at, width)]}
            onPress={() => onPick?.(on ? null : m)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={
              m.count > 1 ? `${m.count} платежа с ${day}` : `${m.name}, ${day}, ${MARK_STATUS[m.status]}`
            }
          >
            <View style={[s.stack, { height: column }]}>
              {icons.map((i, n) => (
                <View key={i.key} style={[s.badge, s.stacked, up(n), on && s.picked]}>
                  <Text style={s.icon}>{i.emoji}</Text>
                </View>
              ))}
              {rest ? (
                <View style={[s.badge, s.stacked, s.more, up(icons.length)]}>
                  <Text style={s.moreText}>{`+${rest}`}</Text>
                </View>
              ) : null}
              {/* over the icons above it: a category's payments, how many */}
              {icons.map((i, n) =>
                i.count > 1 ? (
                  <View key={`n${i.key}`} style={[s.count, { bottom: n * STEP + BADGE - 14 }]}>
                    <Text style={s.countText}>{i.count}</Text>
                  </View>
                ) : null,
              )}
            </View>
            <View style={s.stem} />
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// The payments' marks over the month's bar.
import { StyleSheet } from 'react-native';
import { colors } from '@/shared/theme/theme';
import { font, radius, space, weight } from '@/shared/theme/tokens';

/** a count inside a 13 pt badge: the mark's geometry, smaller than any text role */
const COUNT_GLYPH = 9;
export const markStyles = StyleSheet.create({
  // its height: the tallest column of icons (BarMarks)
  row: { marginTop: space[8] },
  mark: { position: 'absolute', bottom: 0, width: 30, alignItems: 'center' },
  badge: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: { fontSize: font.body },
  // a part's icons in a column up from its stem, each over the one below, a ring of the page between them
  stack: { width: 30, alignItems: 'center' },
  stacked: { position: 'absolute', left: 1, borderWidth: 1.5, borderColor: colors.bg },
  // its stem down to the bar
  stem: { width: 1, height: 6, backgroundColor: colors.faint },
  // a category's payments in one icon: their number at its corner
  count: {
    position: 'absolute',
    right: -5,
    minWidth: 13,
    height: 13,
    borderRadius: radius.sm,
    paddingHorizontal: space[2],
    backgroundColor: colors.muted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: { fontSize: COUNT_GLYPH, lineHeight: 11, fontWeight: weight.bold, color: colors.bg },
  // «+N»: the payments left out of the icons
  more: { backgroundColor: colors.border },
  moreText: { fontSize: font.caption, fontWeight: weight.semibold, color: colors.textSecondary },
  // the mark tapped: outlined
  picked: { borderWidth: 1.5, borderColor: colors.accent },
  // its payments under the bar, instead of «Осталось …»; their state's word coloured
  infoLine: { fontSize: font.meta, color: colors.text, marginTop: space[4] },
  infoPaid: { color: colors.income, fontWeight: weight.semibold },
  infoMissed: { color: colors.warn, fontWeight: weight.semibold },
  infoAhead: { color: colors.muted },
});

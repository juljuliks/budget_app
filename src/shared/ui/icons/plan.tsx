// The plan's kinds and the lists': split, repeat, limit, one-off, trends, list, plus, more, the tabs' tiles and shop.
import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';
import type { P } from './types';

/** An operation split between categories (after Lucide "split", ISC license). */
export const SplitIcon = ({ color, size = 16 }: P) => (
  <Svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <Path d="M16 3h5v5M8 3H3v5" />
    <Path d="M12 22v-8.3a4 4 0 0 0-1.172-2.872L3 3M15 9l6-6" />
  </Svg>
);

/** Charged again and again: a repeating payment (after Lucide "repeat", ISC license). */
export const RepeatIcon = ({ color, size = 20 }: P) => (
  <Svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <Path d="m17 2 4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3" />
  </Svg>
);

/** A plan item with a limit: bars under a thin ceiling line. */
export const LimitIcon = ({ color, size = 22 }: P) => (
  <Svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <Path d="M3 5h18" strokeWidth={1.25} />
    <Path d="M6 20v-6M10 20v-9M14 20v-4M18 20v-7" />
  </Svg>
);

/** A one-off payment in the plan: a price tag (after Lucide "tag", ISC license). */
export const OneOffIcon = ({ color, size = 22 }: P) => (
  <Svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <Path d="M3 12V4h8l10 10-8 8z" />
    <Circle cx={7.5} cy={8} r={1.3} />
  </Svg>
);

/** «Динамика трат»: bars on a base line (by the eye in the stats, on a category's page). */
export const TrendsIcon = ({ color, size = 22 }: P) => (
  <Svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {/* a line going up with its arrow: how the spending goes */}
    <Path d="M3 17l6-6 4 4 8-8" />
    <Path d="M15 7h6v6" />
  </Svg>
);

export const ListIcon = ({ color, size = 22 }: P) => (
  <Svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <Path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />
  </Svg>
);

export const PlusIcon = ({ color, size = 22 }: P) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round">
    <Path d="M12 5v14M5 12h14" />
  </Svg>
);

/** ⋮ — the tab header's menu. */
export const MoreIcon = ({ color, size = 22 }: P) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
    <Circle cx={12} cy={5} r={2} />
    <Circle cx={12} cy={12} r={2} />
    <Circle cx={12} cy={19} r={2} />
  </Svg>
);

/** Four tiles — the categories. */
export const GridIcon = ({ color, size = 22 }: P) => (
  <Svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <Path d="M5 3.5h4a1.5 1.5 0 0 1 1.5 1.5v4A1.5 1.5 0 0 1 9 10.5H5A1.5 1.5 0 0 1 3.5 9V5A1.5 1.5 0 0 1 5 3.5z" />
    <Path d="M15 3.5h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-4A1.5 1.5 0 0 1 13.5 9V5A1.5 1.5 0 0 1 15 3.5z" />
    <Path d="M5 13.5h4a1.5 1.5 0 0 1 1.5 1.5v4A1.5 1.5 0 0 1 9 20.5H5A1.5 1.5 0 0 1 3.5 19v-4A1.5 1.5 0 0 1 5 13.5z" />
    <Path d="M15 13.5h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-4a1.5 1.5 0 0 1-1.5-1.5v-4a1.5 1.5 0 0 1 1.5-1.5z" />
  </Svg>
);

/** A shop front — the merchants. */
export const StoreIcon = ({ color, size = 22 }: P) => (
  <Svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <Path d="M3.5 9.5L5 4h14l1.5 5.5" />
    <Path d="M3.5 9.5a2.8 2.8 0 0 0 5.6 0 2.9 2.9 0 0 0 5.8 0 2.8 2.8 0 0 0 5.6 0" />
    <Path d="M5 12v8h14v-8M10 20v-5h4v5" />
  </Svg>
);

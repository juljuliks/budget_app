// A tap anywhere on the screen but on one element (the bar's payment marks): what that element picked is let go.
import { useMemo, useRef } from 'react';
import type { GestureResponderEvent } from 'react-native';

/** moved further than this (pt): a scroll, not a tap */
const SLOP = 10;

export type TapOutside = ReturnType<typeof useTapOutside>;

/**
 * `onTouchStart` / `onTouchEnd` on the screen's root (touches bubble up to it), `onTouchInside` on the element; the
 * element's owner says what a tap outside does with `set`.
 */
export function useTapOutside() {
  const inside = useRef(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const clear = useRef<(() => void) | null>(null);
  return useMemo(
    () => ({
      onTouchStart: (e: GestureResponderEvent) => {
        start.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
      },
      onTouchEnd: (e: GestureResponderEvent) => {
        const s = start.current;
        const tap = !!s && Math.abs(e.nativeEvent.pageX - s.x) < SLOP && Math.abs(e.nativeEvent.pageY - s.y) < SLOP;
        if (tap && !inside.current) clear.current?.();
        inside.current = false;
        start.current = null;
      },
      onTouchInside: () => {
        inside.current = true;
      },
      set: (f: (() => void) | null) => {
        clear.current = f;
      },
    }),
    [],
  );
}

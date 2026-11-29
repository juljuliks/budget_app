import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  FlatList,
  FlatListProps,
  Keyboard,
  LayoutChangeEvent,
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  PanResponder,
  Pressable,
  ScrollView,
  ScrollViewProps,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme/theme';
import { ToastHost } from './toast';
import TextLink from './TextLink';
import { font, radius, space, weight } from '../theme/tokens';

/** the curve as a plain function (RN's Easing methods aren't bound) */
const cubic = (t: number) => Easing.cubic(t);

type Props = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  /** the title a link (TextLink, "📺 Подписки ›"): e.g. the category's own sheet */
  onTitlePress?: () => void;
  /** a control right of the title (e.g. delete) */
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  /** extra style of the sheet (e.g. a max height) */
  style?: StyleProp<ViewStyle>;
};

/** set by a list inside the sheet (useSheetScroll): whether it is scrolled to its top */
const ScrollTopContext = createContext<((atTop: boolean) => void) | null>(null);

/**
 * A scrolling list inside a sheet. Android's scroll view takes every vertical swipe before JS sees it, so a list
 * that fits on the sheet doesn't scroll at all: a swipe down on it drags the sheet. A longer one scrolls; while it
 * is at its top a swipe down is still offered to the sheet (taken where the platform lets it), and the handle and
 * title always drag. Use it (or SheetFlatList) for any scrolling content of a BottomSheet.
 */
function useSheetScroll(p: Pick<ScrollViewProps, 'onScroll' | 'onLayout' | 'onContentSizeChange'>) {
  const setAtTop = useContext(ScrollTopContext);
  const [viewport, setViewport] = useState(0);
  const [content, setContent] = useState(0);
  return {
    scrollEnabled: content > viewport + 1,
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      setAtTop?.(e.nativeEvent.contentOffset.y <= 0);
      p.onScroll?.(e);
    },
    onLayout: (e: LayoutChangeEvent) => {
      setViewport(e.nativeEvent.layout.height);
      p.onLayout?.(e);
    },
    onContentSizeChange: (w: number, h: number) => {
      setContent(h);
      p.onContentSizeChange?.(w, h);
    },
    scrollEventThrottle: 16,
  };
}

// a tap with the keyboard open does what it taps at once (by default the first one only hides the keyboard): a nested
// list, as the categories in "Новая операция", needs it of its own too
export function SheetScrollView(props: ScrollViewProps) {
  return <ScrollView keyboardShouldPersistTaps="handled" {...props} {...useSheetScroll(props)} />;
}

/** A FlatList inside a sheet, see SheetScrollView. */
export const SheetFlatList = React.forwardRef(function SheetFlatList<T>(
  props: FlatListProps<T>,
  ref: React.ForwardedRef<FlatList<T>>,
) {
  return (
    <FlatList
      ref={ref}
      keyboardShouldPersistTaps="handled"
      {...props}
      {...useSheetScroll({ ...props, onScroll: props.onScroll ?? undefined })}
    />
  );
}) as <T>(props: FlatListProps<T> & { ref?: React.Ref<FlatList<T>> }) => React.ReactElement;

const OPEN_MS = 240;
const CLOSE_MS = 200;
/** a swipe down past this many points, or a quick flick, closes the sheet */
const DRAG_CLOSE = 100;
const FLICK_VY = 0.8;

/**
 * The keyboard's height while it is open (0 — closed), listened to while `on`: the sheet stands on it. Measured by
 * hand: KeyboardAvoidingView in a Modal kept its padding after the keyboard closed, and the sheet hung above the bottom
 * of the screen.
 */
function useKeyboardHeight(on: boolean) {
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const show = Keyboard.addListener('keyboardDidShow', (e) => setKeyboard(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0));
    return () => {
      show.remove();
      hide.remove();
      setKeyboard(0);
    };
  }, [on]);
  return keyboard;
}

/**
 * Every dialog of the app: a sheet sliding up from the bottom. The dimmed backdrop only fades in place (the
 * Modal itself isn't animated: with animationType="slide" the backdrop would slide up with the sheet). Closed by
 * tapping the backdrop, the back button or swiping the sheet down; it stays mounted until the closing animation ends.
 */
export default function BottomSheet({ visible, onClose, title, onTitlePress, headerRight, children, style }: Props) {
  const [mounted, setMounted] = useState(visible);
  const bottom = useSafeAreaInsets().bottom;
  const progress = useRef(new Animated.Value(0)).current;
  const [height, setHeight] = useState(800);
  // how far the sheet is dragged down by a swipe (0 = in place)
  const drag = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // a list inside reports whether it is at its top (useSheetScroll); without one the content is always "at top"
  const atTop = useRef(true);
  const setAtTop = useRef((v: boolean) => {
    atTop.current = v;
  }).current;

  // a vertical swipe down on the sheet drags it; released far or fast enough it closes, otherwise springs back.
  // Taken before the children (capture) while a list inside is at its top; the handle and title drag on touch.
  const down = (g: { dx: number; dy: number }) => g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5;
  const dragger = (onTouch: boolean) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => onTouch,
      onMoveShouldSetPanResponderCapture: (_, g) => atTop.current && down(g),
      onMoveShouldSetPanResponder: (_, g) => down(g),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > DRAG_CLOSE || g.vy > FLICK_VY) onCloseRef.current();
        else Animated.spring(drag, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
      },
      onPanResponderTerminate: () =>
        Animated.spring(drag, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start(),
    });
  const pan = useRef(dragger(false)).current;
  const headerPan = useRef(dragger(true)).current;

  useEffect(() => {
    if (visible) {
      drag.setValue(0);
      atTop.current = true;
      setMounted(true);
      Animated.timing(progress, {
        toValue: 1,
        duration: OPEN_MS,
        easing: Easing.out(cubic),
        useNativeDriver: true,
      }).start();
    } else {
      Animated.timing(progress, {
        toValue: 0,
        duration: CLOSE_MS,
        easing: Easing.in(cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [visible, progress, drag]);

  const keyboard = useKeyboardHeight(mounted);

  const translateY = Animated.add(progress.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }), drag);

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      onRequestClose={onClose}
      statusBarTranslucent
      // open, not sliding away: what the screen tests look in, its toasts too (tests/screens/app.tsx)
      testID={visible ? 'open-sheet' : undefined}
    >
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: progress }]}>
        {/* eslint-disable-next-line app/icon-touchable-hit-slop -- the backdrop: the whole screen */}
        <Pressable
          accessibilityRole="button"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Закрыть"
        />
      </Animated.View>
      {/* the sheet rises above the keyboard */}
      <View style={[styles.wrap, { paddingBottom: keyboard }]} pointerEvents="box-none">
        <Animated.View
          // edge-to-edge: above the system's navigation bar (the keyboard, when up, is above it already)
          style={[
            styles.sheet,
            { paddingBottom: space[24] + (keyboard > 0 ? 0 : bottom) },
            style,
            { transform: [{ translateY }] },
          ]}
          onLayout={(e) => setHeight(e.nativeEvent.layout.height + 40)}
          {...pan.panHandlers}
        >
          {/* the handle and the title start a drag right away, even over a list */}
          <View {...headerPan.panHandlers}>
            <View style={styles.handleZone}>
              <View style={styles.handle} />
            </View>
            {title || headerRight ? (
              <View style={styles.titleRow}>
                {onTitlePress && title ? (
                  <TextLink
                    label={title}
                    onPress={onTitlePress}
                    style={styles.titleText}
                    containerStyle={styles.titleLink}
                    accessibilityLabel={`Открыть: ${title}`}
                    oneLine
                  />
                ) : (
                  <Text style={styles.title}>{title}</Text>
                )}
                {headerRight}
              </View>
            ) : null}
          </View>
          <ScrollTopContext.Provider value={setAtTop}>{children}</ScrollTopContext.Provider>
        </Animated.View>
      </View>
      {/* toasts over this sheet (a closing one hands them back to the window below) */}
      {visible ? <ToastHost /> : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: colors.backdrop },
  wrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '90%',
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingBottom: space[24],
  },
  // a taller touch zone around the handle, easier to grab
  handleZone: { paddingTop: space[8], paddingBottom: space[8], marginBottom: -space[8] },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: radius.xs, backgroundColor: colors.border },
  titleRow: { flexDirection: 'row', alignItems: 'center', paddingRight: space[12] },
  title: {
    flex: 1,
    fontSize: font.title,
    fontWeight: weight.semibold,
    color: colors.text,
    paddingHorizontal: space[20],
    paddingTop: space[12],
    paddingBottom: space[8],
  },
  titleLink: { flex: 1, paddingHorizontal: space[20], paddingTop: space[12], paddingBottom: space[8] },
  titleText: { fontSize: font.title, fontWeight: weight.semibold },
});

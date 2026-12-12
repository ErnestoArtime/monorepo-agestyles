import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";

/**
 * AG-80: the motion of the buyer app. Small, quick and physical: lists settle in one after
 * another, controls give when pressed, and a saved favourite or an added product answers with a
 * short pop. Everything respects the device's «reducir movimiento» setting: with it on nothing
 * moves and the content simply shows. Only opacity and transforms are animated (native driver).
 */

/** Whether the person asked the device to reduce motion; follows the setting while the app runs. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => alive && setReduced(value))
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => {
      alive = false;
      subscription.remove();
    };
  }, []);
  return reduced;
}

/** Items that already came in once: a list that remounts its rows while scrolling does not replay. */
const revealed = new Set<string>();
const MAX_REMEMBERED = 400;

/** Gap between the entrances of neighbouring items, and how many wait for their turn at most. */
const STAGGER_MS = 55;
const MAX_STAGGER_STEPS = 8;

/**
 * Fades its content in while it rises a little, once. `index` staggers neighbours so a grid
 * fills in like a wave; `id` keeps the entrance from replaying when the row is mounted again.
 */
export function Reveal({
  children,
  index = 0,
  id,
  style,
}: {
  children: React.ReactNode;
  index?: number;
  id?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const skip = reduced || (id !== undefined && revealed.has(id));
  const progress = useRef(new Animated.Value(skip ? 1 : 0)).current;

  useEffect(() => {
    if (skip) {
      progress.setValue(1);
      return;
    }
    if (id !== undefined) {
      if (revealed.size >= MAX_REMEMBERED) revealed.clear();
      revealed.add(id);
    }
    Animated.timing(progress, {
      toValue: 1,
      duration: 380,
      delay: Math.min(index, MAX_STAGGER_STEPS) * STAGGER_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    // Runs once per mount: the entrance is about arriving, not about every re-render.
  }, []);

  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [
            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * A pressable that shrinks a little under the finger and springs back, and on the web lifts
 * slightly under the pointer. Takes the same props as `Pressable`, including the style function.
 */
export function PressScale({
  style,
  onPressIn,
  onPressOut,
  onHoverIn,
  onHoverOut,
  scaleTo = 0.97,
  hoverScale = 1,
  ...rest
}: Omit<PressableProps, "style"> & {
  style?: StyleProp<ViewStyle> | ((state: { pressed: boolean }) => StyleProp<ViewStyle>);
  /** Size while pressed (1 = unchanged). */
  scaleTo?: number;
  /** Size under a mouse pointer (web); 1 keeps it still. */
  hoverScale?: number;
}) {
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const [pressed, setPressed] = useState(false);
  const spring = (to: number) => {
    if (reduced) return;
    Animated.spring(scale, {
      toValue: to,
      speed: 42,
      bounciness: 7,
      useNativeDriver: true,
    }).start();
  };
  const resolved = typeof style === "function" ? style({ pressed }) : style;
  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(event) => {
        setPressed(true);
        spring(scaleTo);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        setPressed(false);
        spring(1);
        onPressOut?.(event);
      }}
      onHoverIn={(event) => {
        if (hoverScale !== 1) spring(hoverScale);
        onHoverIn?.(event);
      }}
      onHoverOut={(event) => {
        if (hoverScale !== 1) spring(1);
        onHoverOut?.(event);
      }}
      style={[resolved, { transform: [{ scale }] }]}
    />
  );
}

/** Gives a quick pop to its content each time `active` turns on (a heart saved, a product added). */
export function PopWhen({
  active,
  count,
  children,
  style,
}: {
  active: boolean;
  count?: number;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  const previous = useRef(count);
  useEffect(() => {
    const increased = count === undefined || count > (previous.current ?? 0);
    previous.current = count;
    // Not on the first render: a heart that was already saved must not jump when the list opens.
    if (first.current) {
      first.current = false;
      return;
    }
    if (!active || reduced || !increased) return;
    Animated.sequence([
      Animated.timing(scale, {
        toValue: 1.35,
        duration: 110,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.spring(scale, { toValue: 1, speed: 20, bounciness: 14, useNativeDriver: true }),
    ]).start();
  }, [active, count, reduced, scale]);
  return <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>;
}

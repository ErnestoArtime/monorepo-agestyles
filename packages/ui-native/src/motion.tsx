import { motion } from "@agestyles/design-tokens";
import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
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

// One native subscription for the whole list, including its skeletons and press targets.
const listeners = new Set<() => void>();
let reducedMotion = true;
let unsubscribe: (() => void) | undefined;

function subscribeMotion(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    let current = true;
    const update = (value: boolean) => {
      if (reducedMotion === value) return;
      reducedMotion = value;
      listeners.forEach((notify) => notify());
    };
    if (Platform.OS === "web" && typeof window !== "undefined" && window.matchMedia) {
      const media = window.matchMedia("(prefers-reduced-motion: reduce)");
      update(media.matches);
      const changed = (event: MediaQueryListEvent) => update(event.matches);
      if (typeof media.addEventListener === "function") {
        media.addEventListener("change", changed);
        unsubscribe = () => media.removeEventListener("change", changed);
      } else {
        media.addListener(changed);
        unsubscribe = () => media.removeListener(changed);
      }
      return () => {
        listeners.delete(listener);
        if (!listeners.size) unsubscribe?.();
      };
    }
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (value) => {
      current = false;
      update(value);
    });
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => current && update(value))
      .catch(() => undefined);
    unsubscribe = () => {
      current = false;
      subscription.remove();
    };
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) unsubscribe?.();
  };
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeMotion,
    () => reducedMotion,
    () => true,
  );
}

/** Items that already came in once: a list that remounts its rows while scrolling does not replay. */
const revealed = new Set<string>();
const MAX_REMEMBERED = 400;

/** Gap between the entrances of neighbouring items, and how many wait for their turn at most. */
const STAGGER_MS = 32;
const MAX_STAGGER_STEPS = 4;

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
  const skip = useRef(reduced || (id !== undefined && revealed.has(id))).current;
  const [progress] = useState(() => new Animated.Value(skip ? 1 : 0));

  useEffect(() => {
    if (skip || reduced) {
      progress.setValue(1);
      return;
    }
    if (id !== undefined) {
      if (revealed.size >= MAX_REMEMBERED) revealed.clear();
      revealed.add(id);
    }
    const entrance = Animated.timing(progress, {
      toValue: 1,
      duration: motion.standard,
      delay: Math.min(index, MAX_STAGGER_STEPS) * STAGGER_MS,
      easing: Easing.bezier(...motion.easeOut),
      isInteraction: false,
      useNativeDriver: true,
    });
    entrance.start();
    return () => entrance.stop();
  }, [progress, skip, reduced, id, index]);

  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [
            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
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
  style?:
    | StyleProp<ViewStyle>
    | ((state: { pressed: boolean; hovered: boolean }) => StyleProp<ViewStyle>);
  /** Size while pressed (1 = unchanged). */
  scaleTo?: number;
  /** Size under a mouse pointer (web); 1 keeps it still. */
  hoverScale?: number;
}) {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const [pressed, setPressed] = useState(false);
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (reduced) scale.setValue(1);
  }, [reduced, scale]);
  const spring = (to: number) => {
    if (reduced) return;
    Animated.spring(scale, {
      toValue: to,
      ...motion.spring,
      isInteraction: false,
      useNativeDriver: true,
    }).start();
  };
  const resolved = typeof style === "function" ? style({ pressed, hovered }) : style;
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
        setHovered(true);
        if (hoverScale !== 1) spring(hoverScale);
        onHoverIn?.(event);
      }}
      onHoverOut={(event) => {
        setHovered(false);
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
  const [scale] = useState(() => new Animated.Value(1));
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
    if (reduced) {
      scale.setValue(1);
      return;
    }
    if (!active || !increased) return;
    Animated.sequence([
      Animated.timing(scale, {
        toValue: 1.35,
        duration: 110,
        easing: Easing.out(Easing.quad),
        isInteraction: false,
        useNativeDriver: true,
      }),
      Animated.spring(scale, {
        toValue: 1,
        speed: 20,
        bounciness: 14,
        isInteraction: false,
        useNativeDriver: true,
      }),
    ]).start();
  }, [active, count, reduced, scale]);
  return <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>;
}

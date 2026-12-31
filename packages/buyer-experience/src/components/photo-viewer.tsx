import { motion } from "@agestyles/design-tokens";
import { mediaVariant } from "@agestyles/api-client/media";
import { Icon, type IconName } from "@agestyles/icons";
import { useReducedMotion } from "@agestyles/ui-native";
import { Image } from "expo-image";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { clampZoom, FIT, zoomAt, type Zoom } from "../lib/zoom";

/** How far a finger goes to change the photo or to close. */
const SWIPE = 60;

/**
 * A product's photos on the whole screen (AG-256): pinch or double tap to enlarge, drag to look
 * around, swipe to the next one. It is mounted only while it is open.
 */
export function PhotoViewer({
  images,
  start = 0,
  label = "Foto",
  onClose,
}: {
  images: string[];
  start?: number;
  label?: string;
  onClose: () => void;
}) {
  const size = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(start);
  const [enlarged, setEnlarged] = useState(false);
  const values = useRef({
    scale: new Animated.Value(1),
    x: new Animated.Value(0),
    y: new Animated.Value(0),
  }).current;
  const now = useRef<Zoom>(FIT);
  const from = useRef<Zoom>(FIT);

  const place = (next: Zoom, animated = false) => {
    now.current = next;
    setEnlarged(next.scale > 1);
    for (const key of ["scale", "x", "y"] as const)
      if (animated && !reduced)
        Animated.timing(values[key], {
          toValue: next[key],
          duration: motion.standard,
          easing: Easing.bezier(...motion.easeOut),
          useNativeDriver: false,
        }).start();
      else {
        values[key].stopAnimation();
        values[key].setValue(next[key]);
      }
  };
  const go = (step: number) => {
    const next = index + step;
    place(FIT, next < 0 || next >= images.length);
    if (next >= 0 && next < images.length) setIndex(next);
  };
  const toggle = (point = { x: size.width / 2, y: size.height / 2 }) =>
    place(now.current.scale > 1 ? FIT : zoomAt(FIT, 2.5, point, size), true);

  // The gestures live as long as the viewer; what they call is always the last render's.
  const actions = { place, go, toggle, onClose, size };
  const latest = useRef(actions);
  latest.current = actions;
  const gesture = useMemo(() => {
    const begin = () => {
      from.current = now.current;
    };
    const pinch = Gesture.Pinch()
      .runOnJS(true)
      .onStart(begin)
      .onUpdate(({ scale, focalX, focalY }) =>
        latest.current.place(
          zoomAt(
            from.current,
            from.current.scale * scale,
            { x: focalX, y: focalY },
            latest.current.size,
          ),
        ),
      );
    const pan = Gesture.Pan()
      .runOnJS(true)
      .maxPointers(1)
      .onStart(begin)
      .onUpdate(({ translationX, translationY }) => {
        const { scale, x, y } = from.current;
        if (now.current.scale > 1)
          latest.current.place(
            clampZoom({ scale, x: x + translationX, y: y + translationY }, latest.current.size),
          );
        // At its size it only follows the finger: letting go decides.
        else latest.current.place({ scale: 1, x: translationX, y: Math.max(0, translationY) });
      })
      .onEnd(({ translationX, translationY }) => {
        if (now.current.scale > 1) return;
        if (Math.abs(translationX) > Math.max(SWIPE, Math.abs(translationY)))
          latest.current.go(translationX < 0 ? 1 : -1);
        else if (translationY > SWIPE * 2) latest.current.onClose();
        else latest.current.place(FIT, true);
      });
    const twice = Gesture.Tap()
      .runOnJS(true)
      .numberOfTaps(2)
      .onEnd(({ x, y }) => latest.current.toggle({ x, y }));
    return Gesture.Simultaneous(pinch, pan, twice);
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const key = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") latest.current.go(1);
      if (event.key === "ArrowLeft") latest.current.go(-1);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  const button = (icon: IconName, text: string, onPress: () => void) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={text}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Icon name={icon} size={22} color="#fff" />
    </Pressable>
  );
  const url = images[index];
  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType={reduced ? "none" : "fade"}
      onRequestClose={onClose}
    >
      {/* A modal is another window on Android: the gestures need their own root in it. */}
      <GestureHandlerRootView style={styles.root}>
        <GestureDetector gesture={gesture} touchAction="none">
          <View style={styles.stage} collapsable={false} accessibilityViewIsModal>
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                {
                  transform: [
                    { translateX: values.x },
                    { translateY: values.y },
                    { scale: values.scale },
                  ],
                },
              ]}
            >
              <Image
                key={url}
                source={{ uri: mediaVariant(url, 1600) }}
                // Already on the phone from the page: it is there while the large one arrives.
                placeholder={{ uri: mediaVariant(url, 800) }}
                placeholderContentFit="contain"
                contentFit="contain"
                style={StyleSheet.absoluteFill}
                accessibilityLabel={`${label} ${index + 1} de ${images.length}`}
              />
            </Animated.View>
          </View>
        </GestureDetector>
        <View pointerEvents="box-none" style={[styles.bar, { top: insets.top + 12 }]}>
          <Text accessibilityLiveRegion="polite" style={styles.count}>
            {images.length > 1 ? `${index + 1} de ${images.length}` : ""}
          </Text>
          {button(enlarged ? "minus" : "plus", enlarged ? "Ver entera" : "Ampliar", () => toggle())}
          {button("close", "Cerrar la foto", onClose)}
        </View>
        {images.length > 1 ? (
          <View
            pointerEvents="box-none"
            style={[styles.bar, styles.steps, { bottom: insets.bottom + 16 }]}
          >
            {index > 0 ? button("arrowLeft", "Foto anterior", () => go(-1)) : <View />}
            {index < images.length - 1 ? (
              button("arrowRight", "Foto siguiente", () => go(1))
            ) : (
              <View />
            )}
          </View>
        ) : null}
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // Black in both themes, so the photo is all there is to look at.
  root: { flex: 1, backgroundColor: "#000" },
  stage: { flex: 1, overflow: "hidden" },
  bar: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  steps: { justifyContent: "space-between" },
  count: { flex: 1, color: "#fff", fontSize: 15, fontWeight: "600" },
  button: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.6)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.35)",
  },
  pressed: { opacity: 0.6 },
});

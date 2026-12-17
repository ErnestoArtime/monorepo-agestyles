import { Icon } from "@agestyles/icons";
import { useReducedMotion, useUiTheme } from "@agestyles/ui-native";
import React, { useRef, useState } from "react";
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ViewStyle,
} from "react-native";

const webSnap = { scrollSnapAlign: "start" } as ViewStyle;

/** Only mounted for a card with several photos. Vertical scroll and card actions stay separate. */
export function ProductCardGallery({
  images,
  title,
  onOpen,
}: {
  images: string[];
  title: string;
  onOpen: () => void;
}) {
  const { color } = useUiTheme();
  const reducedMotion = useReducedMotion();
  const scroll = useRef<ScrollView>(null);
  const lastScrollAt = useRef(0);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState(0);

  function select(delta: -1 | 1) {
    const next = Math.max(0, Math.min(images.length - 1, active + delta));
    scroll.current?.scrollTo({ x: width * next, animated: !reducedMotion });
  }

  function onScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    lastScrollAt.current = Date.now();
    const index = Math.round(event.nativeEvent.contentOffset.x / width);
    setActive(Math.max(0, Math.min(images.length - 1, index)));
  }

  const control = (delta: -1 | 1) => {
    const disabled = !width || (delta === -1 ? active === 0 : active >= images.length - 1);
    return (
      <Pressable
        onPress={() => select(delta)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`${delta === -1 ? "Foto anterior" : "Foto siguiente"}: ${title}`}
        accessibilityState={{ disabled }}
        style={({ pressed }) => [
          styles.control,
          delta === -1 ? styles.previous : styles.next,
          { backgroundColor: pressed ? color.action : color.surface, borderColor: color.border },
          disabled && styles.unavailable,
        ]}
      >
        {({ pressed }) => (
          <View style={delta === -1 ? styles.leftArrow : undefined}>
            <Icon name="chevronRight" size={17} color={pressed ? color.onAction : color.text} />
          </View>
        )}
      </Pressable>
    );
  };

  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={({ nativeEvent }) => {
        const nextWidth = nativeEvent.layout.width;
        if (nextWidth > 0 && nextWidth !== width) {
          setWidth(nextWidth);
          // Rebuild the page geometry after rotation/resize, so offsets stay in sync.
          setActive(0);
        }
      }}
    >
      {width ? (
        <ScrollView
          key={width}
          ref={scroll}
          horizontal
          pagingEnabled
          directionalLockEnabled
          showsHorizontalScrollIndicator={false}
          bounces={false}
          overScrollMode="never"
          scrollEventThrottle={32}
          onScroll={onScroll}
        >
          {images.map((uri, index) => (
            <Pressable
              key={uri}
              accessible={index === active}
              importantForAccessibility={index === active ? "auto" : "no-hide-descendants"}
              focusable={index === active}
              accessibilityRole="button"
              accessibilityLabel={`Abrir ${title}. Foto ${index + 1} de ${images.length}`}
              onPress={() => {
                // Some browsers synthesize a click at the end of a horizontal touch scroll.
                if (Date.now() - lastScrollAt.current > 180) onOpen();
              }}
              style={[{ width, height: width }, Platform.OS === "web" && webSnap]}
            >
              {Math.abs(active - index) <= 1 ? (
                <Image source={{ uri }} resizeMode="cover" style={StyleSheet.absoluteFill} />
              ) : null}
            </Pressable>
          ))}
        </ScrollView>
      ) : (
        <Image source={{ uri: images[0] }} resizeMode="cover" style={StyleSheet.absoluteFill} />
      )}
      {active > 0 ? control(-1) : null}
      {active < images.length - 1 ? control(1) : null}
      <View
        pointerEvents="none"
        style={[styles.status, { backgroundColor: color.surface, borderColor: color.border }]}
      >
        {images.length <= 6 ? (
          <View accessible={false} style={styles.dots}>
            {images.map((uri, index) => (
              <View
                key={uri}
                style={[
                  styles.dot,
                  { backgroundColor: index === active ? color.action : color.muted },
                ]}
              />
            ))}
          </View>
        ) : null}
        <Text
          accessibilityLabel={`Foto ${active + 1} de ${images.length}`}
          accessibilityLiveRegion="polite"
          style={[styles.count, { color: color.text }]}
        >
          {active + 1}/{images.length}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  control: {
    position: "absolute",
    top: "50%",
    transform: [{ translateY: -22 }],
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  previous: { left: 3 },
  leftArrow: { transform: [{ rotate: "180deg" }] },
  next: { right: 3 },
  unavailable: { opacity: 0.55 },
  status: {
    position: "absolute",
    alignSelf: "center",
    bottom: 7,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 3,
    paddingHorizontal: 7,
    gap: 6,
  },
  dots: { flexDirection: "row", gap: 3 },
  dot: { width: 4, height: 4, borderRadius: 2 },
  count: { fontSize: 10, fontVariant: ["tabular-nums"], fontWeight: "700" },
});

import { mediaVariant } from "@agestyles/api-client/media";
import { palette } from "@agestyles/design-tokens";
import { useReducedMotion } from "@agestyles/ui-native";
import { useIsFocused } from "@react-navigation/native";
import { Icon } from "@agestyles/icons";
import { Image } from "expo-image";
import React, { useEffect, useRef, useState } from "react";
import {
  Linking,
  Platform,
  useWindowDimensions,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Colors } from "../constants/theme";
import { useColorScheme } from "../hooks/use-color-scheme";
import type { HomeBanner } from "../lib/storefront";

/**
 * Home banners (AG-34), managed in Negocio's administration: one slide at a time, swipe or
 * arrows, auto-advance every 6 s (paused while the person interacts), page counter and pause control.
 */
export function HomeCarousel({
  banners,
  refreshing = false,
  height: requestedHeight,
  onOpen,
}: {
  banners: HomeBanner[];
  refreshing?: boolean;
  height: number;
  onOpen: (banner: HomeBanner) => void;
}) {
  const dark = useColorScheme() === "dark";
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  const { fontScale } = useWindowDimensions();
  const multiple = banners.length > 1;
  const minHeight = Math.max(requestedHeight, Math.ceil(158 * fontScale) + (multiple ? 84 : 36));
  const [controlsHeight, setControlsHeight] = useState(44);
  const [hovered, setHovered] = useState(false);
  const [width, setWidth] = useState(0);
  const wide = width >= 640 * fontScale;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const scroller = useRef<ScrollView>(null);

  const go = (next: number) => {
    const target = (next + banners.length) % banners.length;
    setIndex(target);
    scroller.current?.scrollTo({ x: target * width, animated: !reduced });
  };

  useEffect(() => {
    if (refreshing || !focused || reduced || hovered || paused || banners.length < 2 || !width)
      return;
    const timer = setInterval(() => go(index + 1), 6000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshing, banners.length, index, paused, width, focused, reduced, hovered]);

  useEffect(() => {
    const page = Math.max(0, Math.min(index, banners.length - 1));
    if (page !== index) setIndex(page);
    if (width) scroller.current?.scrollTo({ x: page * width, animated: false });
    // A resize changes the snap offsets. Normal navigation animates in go().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, banners.length]);

  const onScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width) setIndex(Math.round(event.nativeEvent.contentOffset.x / width));
  };

  return (
    <View
      style={[styles.frame, { minHeight }]}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
      accessibilityRole="none"
      accessibilityLabel="Destacamos"
    >
      {width > 0 && (
        <ScrollView
          ref={scroller}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={onScrollEnd}
          onScrollBeginDrag={() => setPaused(true)}
        >
          {banners.map((banner) => (
            <Pressable
              key={banner.id}
              onPress={() => onOpen(banner)}
              onHoverIn={() => setHovered(true)}
              onFocus={() => setPaused(true)}
              onHoverOut={() => setHovered(false)}
              accessibilityRole={banner.link.kind === "none" ? "image" : "link"}
              accessibilityLabel={banner.title}
              style={[
                styles.slide,
                { width, minHeight, paddingBottom: multiple ? controlsHeight + 18 : 22 },
              ]}
            >
              <Image
                // Decorative: the banner's title is written over it.
                accessibilityLabel=""
                transition={Platform.OS === "web" && !reduced ? 260 : 0}
                source={{ uri: mediaVariant(banner.image_url, width <= 520 ? 800 : 1600) }}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
              />
              <View
                pointerEvents="none"
                style={[styles.shade, wide ? styles.side : styles.bottom]}
              />
              <View style={[styles.copy, wide && styles.wideCopy]}>
                <Text style={[styles.title, wide && styles.wideTitle]} numberOfLines={2}>
                  {banner.title}
                </Text>
                {banner.subtitle ? (
                  <Text style={styles.subtitle} numberOfLines={2}>
                    {banner.subtitle}
                  </Text>
                ) : null}
                {banner.link.kind !== "none" ? (
                  <View
                    style={[
                      styles.cta,
                      {
                        backgroundColor: dark ? Colors.dark.tint : palette.ivory,
                      },
                    ]}
                  >
                    <Text style={[styles.ctaText, { color: palette.nightBlue }]}>
                      {banner.cta ?? "Ver más"}
                    </Text>
                    <Icon name="arrowRight" size={14} color={palette.nightBlue} />
                  </View>
                ) : null}
              </View>
            </Pressable>
          ))}
        </ScrollView>
      )}
      {multiple ? (
        <View
          style={styles.controls}
          onLayout={(event) => setControlsHeight(event.nativeEvent.layout.height)}
        >
          {!reduced ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setPaused(!paused)}
              style={[styles.control, styles.pause]}
            >
              <Text style={styles.controlText}>{paused ? "Reanudar" : "Pausar"}</Text>
            </Pressable>
          ) : null}
          <View style={styles.navigation}>
            <Pressable
              onPress={() => {
                setPaused(true);
                go(index - 1);
              }}
              accessibilityRole="button"
              accessibilityLabel="Banner anterior"
              style={styles.control}
            >
              <Icon name="arrowLeft" size={18} color={palette.white} />
            </Pressable>
            <Text
              style={styles.controlText}
              accessibilityLabel={`Banner ${index + 1} de ${banners.length}`}
            >
              {index + 1} / {banners.length}
            </Text>
            <Pressable
              onPress={() => {
                setPaused(true);
                go(index + 1);
              }}
              accessibilityRole="button"
              accessibilityLabel="Banner siguiente"
              style={styles.control}
            >
              <Icon name="arrowRight" size={18} color={palette.white} />
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** Where a banner leads (category, product, store or an external page). */
export function openBannerLink(
  banner: HomeBanner,
  handlers: {
    category: (id: string, name: string) => void;
    product: (id: string) => void;
    seller: (id: string, name: string) => void;
  },
) {
  const { kind, value, label } = banner.link;
  if (!value) return;
  if (kind === "category") handlers.category(value, label ?? banner.title);
  else if (kind === "product") handlers.product(value);
  else if (kind === "seller") handlers.seller(value, label ?? banner.title);
  else if (kind === "url") void Linking.openURL(value);
}

// React Native Web uses CSS. Native uses the gradient property available in RN 0.81.
function overlay(gradient: string) {
  return Platform.OS === "web"
    ? { backgroundImage: gradient }
    : { experimental_backgroundImage: gradient };
}

const styles = StyleSheet.create({
  frame: { borderRadius: 18, overflow: "hidden", backgroundColor: palette.graphite },
  slide: { justifyContent: "flex-end", paddingTop: 16 },
  shade: { ...StyleSheet.absoluteFillObject, backgroundColor: palette.nightBlue + "40" },
  side: overlay(
    `linear-gradient(90deg, ${palette.nightBlue}ed 0%, ${palette.nightBlue}a8 42%, ${palette.nightBlue}00 89%)`,
  ),
  bottom: overlay(
    `linear-gradient(25deg, ${palette.nightBlue}fa 0%, ${palette.nightBlue}b8 50%, ${palette.nightBlue}00 100%)`,
  ),
  copy: { marginHorizontal: 18, gap: 6 },
  wideCopy: { marginHorizontal: 36, maxWidth: "48%", gap: 10, marginBottom: 14 },
  wideTitle: { fontSize: 38, lineHeight: 44 },
  title: {
    color: palette.white,
    fontSize: 26,
    lineHeight: 30,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  subtitle: { color: palette.white, fontSize: 15, lineHeight: 21, opacity: 0.95 },
  cta: {
    alignSelf: "flex-start",
    marginTop: 6,
    paddingHorizontal: 16,
    minHeight: 44,
    borderRadius: 22,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  ctaText: { flexShrink: 1, fontSize: 14, fontWeight: "700" },
  controls: {
    position: "absolute",
    bottom: 7,
    left: 12,
    right: 12,
    flexDirection: "row",
    alignItems: "center",
  },
  pause: { flexShrink: 1, backgroundColor: palette.nightBlue + "bc", borderRadius: 24 },
  navigation: {
    backgroundColor: palette.nightBlue + "bc",
    borderRadius: 24,
    marginLeft: "auto",
    flexDirection: "row",
    alignItems: "center",
  },
  control: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  controlText: {
    textAlign: "center",
    color: palette.white,
    fontSize: 13,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
});

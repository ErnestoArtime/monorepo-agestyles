import { mediaVariant } from "@agestyles/api-client/media";
import { Colors } from "../constants/theme";
import { useColorScheme } from "../hooks/use-color-scheme";
import { Image } from "expo-image";
import React, { useEffect, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { PhotoViewer } from "./photo-viewer";

interface ProductImageSliderProps {
  images: string[];
  /** Square slides as wide as the gallery (product page in a wide browser). */
  square?: boolean;
  /** Clickable thumbnails under the main image instead of dots. */
  thumbnails?: boolean;
  /** Photo to show, such as the one of the chosen colour; -1 leaves the gallery where it is. */
  focus?: number;
}

/** Swipeable gallery sized to its container, so it works in sheets, phones and wide pages. */
export function ProductImageSlider({
  images,
  square,
  thumbnails,
  focus = -1,
}: ProductImageSliderProps) {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [width, setWidth] = useState(0);
  const [enlarged, setEnlarged] = useState<number | null>(null);
  const imageListRef = useRef<FlatList<string>>(null);
  const height = square ? width : Math.min(360, Math.round(width * 0.9));

  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: { index: number | null }[] }) => {
      if (viewableItems.length > 0) setCurrentImageIndex(viewableItems[0].index || 0);
    },
  ).current;

  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 50 }).current;

  const measured = width > 0;
  useEffect(() => {
    if (!measured || focus < 0 || focus >= images.length) return;
    setCurrentImageIndex(focus);
    imageListRef.current?.scrollToIndex({ index: focus, animated: true });
  }, [measured, focus, images.length]);

  if (images.length === 0) return null;

  const show = (index: number) => {
    setCurrentImageIndex(index);
    imageListRef.current?.scrollToIndex({ index, animated: true });
  };

  return (
    <View
      style={styles.container}
      onLayout={(event: LayoutChangeEvent) => setWidth(Math.round(event.nativeEvent.layout.width))}
    >
      {width > 0 ? (
        <FlatList
          ref={imageListRef}
          data={images}
          // Known before the first drawing: Android ignores a scroll asked for that early.
          initialScrollIndex={focus > 0 && focus < images.length ? focus : undefined}
          renderItem={({ item, index }) => (
            <Pressable
              onPress={() => setEnlarged(index)}
              accessibilityRole="button"
              accessibilityLabel={`Ampliar la foto ${index + 1} de ${images.length}`}
            >
              <Image
                // Phones get the 800 px variant; wide galleries the full 1600 px image.
                source={{ uri: mediaVariant(item, width <= 520 ? 800 : 1600) }}
                style={{ width, height, backgroundColor: colors.imagePlaceholder }}
                contentFit={square ? "contain" : "cover"}
              />
            </Pressable>
          )}
          keyExtractor={(_, index) => `image-${index}`}
          getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={viewabilityConfig}
        />
      ) : (
        // Square galleries keep their size before measuring, so a dialog does not jump.
        <View style={square ? { aspectRatio: 1 } : { height }} />
      )}
      {images.length > 1 && thumbnails ? (
        <View style={styles.thumbnails}>
          {images.map((uri, index) => (
            <Pressable
              key={`thumb-${index}`}
              onPress={() => show(index)}
              accessibilityRole="button"
              accessibilityLabel={`Ver foto ${index + 1} de ${images.length}`}
              accessibilityState={{ selected: currentImageIndex === index }}
              style={[
                styles.thumbnail,
                { borderColor: currentImageIndex === index ? colors.tint : colors.border },
              ]}
            >
              <Image
                source={{ uri: mediaVariant(uri, 400) }}
                style={[styles.thumbnailImage, { backgroundColor: colors.imagePlaceholder }]}
                contentFit="cover"
              />
            </Pressable>
          ))}
        </View>
      ) : images.length > 1 ? (
        <View style={styles.pagination}>
          {images.map((_, index) => (
            <View
              key={index}
              style={[
                styles.paginationDot,
                {
                  backgroundColor: currentImageIndex === index ? colors.tint : colors.icon + "40",
                },
              ]}
            />
          ))}
        </View>
      ) : null}
      {enlarged === null ? null : (
        <PhotoViewer images={images} start={enlarged} onClose={() => setEnlarged(null)} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { position: "relative", width: "100%" },
  pagination: {
    position: "absolute",
    bottom: 16,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
  },
  paginationDot: { width: 8, height: 8, borderRadius: 4 },
  thumbnails: { flexDirection: "row", flexWrap: "wrap", gap: 10, padding: 12 },
  thumbnail: { width: 72, height: 72, borderRadius: 10, borderWidth: 2, overflow: "hidden" },
  thumbnailImage: { width: "100%", height: "100%" },
});

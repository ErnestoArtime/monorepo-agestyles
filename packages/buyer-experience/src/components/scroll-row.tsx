import { Icon } from "@agestyles/icons";
import { useReducedMotion, useUiTheme } from "@agestyles/ui-native";
import React, { useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useResponsive } from "../hooks/use-responsive";

/** A row that scrolls sideways; with a mouse, arrows at the edge that has more to see (AG-304). */
export function ScrollRow({
  children,
  contentContainerStyle,
}: {
  children: React.ReactNode;
  contentContainerStyle?: StyleProp<ViewStyle>;
}) {
  const { isWideWeb } = useResponsive();
  const { color } = useUiTheme();
  const reduced = useReducedMotion();
  const scroller = useRef<ScrollView>(null);
  const [offset, setOffset] = useState(0);
  const [width, setWidth] = useState(0);
  const [content, setContent] = useState(0);

  const row = (
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={contentContainerStyle}
      {...(isWideWeb
        ? {
            onScroll: (event) => setOffset(event.nativeEvent.contentOffset.x),
            scrollEventThrottle: 100,
            onLayout: (event) => setWidth(event.nativeEvent.layout.width),
            onContentSizeChange: (next) => setContent(next),
          }
        : {})}
    >
      {children}
    </ScrollView>
  );
  if (!isWideWeb) return row;

  const arrow = (direction: -1 | 1) => (
    <Pressable
      // The keyboard already reaches what is in the row, which scrolls with it.
      tabIndex={-1}
      accessibilityRole="button"
      accessibilityLabel={direction === 1 ? "Ver más" : "Ver anteriores"}
      onPress={() =>
        scroller.current?.scrollTo({
          x: Math.max(0, Math.min(content - width, offset + direction * width * 0.8)),
          animated: !reduced,
        })
      }
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.arrow,
        direction === 1 ? { right: 4 } : { left: 4 },
        {
          backgroundColor: hovered ? color.quietSurface : color.surface,
          borderColor: color.border,
        },
      ]}
    >
      <View style={direction === -1 && { transform: [{ rotate: "180deg" }] }}>
        <Icon name="chevronRight" size={20} color={color.text} />
      </View>
    </Pressable>
  );
  return (
    <View style={styles.host}>
      {row}
      {offset > 8 ? arrow(-1) : null}
      {offset + width < content - 8 ? arrow(1) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  host: { justifyContent: "center" },
  arrow: {
    position: "absolute",
    zIndex: 2,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 2px 8px rgba(20,46,74,0.18)",
  },
});

import { Icon } from "@agestyles/icons";
import { useUiTheme } from "@agestyles/ui-native";
import React, { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

/**
 * A small «i» that explains where a CUP reference comes from («Tasa informativa · Fuente:
 * elTOQUE · fecha») only when asked, instead of repeating that line on every price. The source
 * stays one tap away, as elTOQUE's licence (CC BY 4.0) asks. On the web it is a small floating
 * card that opens under the pointer (or on click) without moving the page; on phones it opens
 * under the price.
 */
export function RateInfo({
  text,
  children,
  align = "flex-end",
}: {
  text: string;
  /** What the «i» sits next to (the CUP amount), so it reads as one line with it. */
  children?: React.ReactNode;
  align?: "flex-end" | "flex-start";
}) {
  const { color } = useUiTheme();
  const [open, setOpen] = useState(false);
  const web = Platform.OS === "web";
  return (
    <View style={[styles.wrap, { alignItems: align }, web && open && styles.raised]}>
      <View style={styles.row}>
        {children}
        <Pressable
          onPress={() => setOpen((value) => !value)}
          onHoverIn={web ? () => setOpen(true) : undefined}
          onHoverOut={web ? () => setOpen(false) : undefined}
          accessibilityRole="button"
          accessibilityLabel="Información sobre la tasa de cambio"
          accessibilityState={{ expanded: open }}
          hitSlop={10}
          style={({ pressed }) => [styles.button, pressed && { opacity: 0.6 }]}
        >
          <Icon name="info" size={15} color={open ? color.action : color.muted} />
        </Pressable>
      </View>
      {open && web ? (
        <View
          role="tooltip"
          pointerEvents="none"
          style={[
            styles.popover,
            align === "flex-end" ? { right: 0 } : { left: 0 },
            { backgroundColor: color.surface, borderColor: color.border },
          ]}
        >
          <Text style={[styles.popoverText, { color: color.text }]}>{text}</Text>
        </View>
      ) : open ? (
        <Text style={[styles.text, { color: color.muted }]}>{text}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 4 },
  button: { width: 22, height: 22, alignItems: "center", justifyContent: "center" },
  text: { fontSize: 11, lineHeight: 15 },
  raised: { zIndex: 20 },
  popover: {
    position: "absolute",
    top: "100%",
    marginTop: 6,
    width: 240,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    shadowColor: "#000",
    shadowOpacity: 0.22,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    zIndex: 20,
  },
  popoverText: { fontSize: 12, lineHeight: 17 },
});

import { Icon } from "@agestyles/icons";
import { useUiTheme } from "@agestyles/ui-native";
import React, { useEffect, useRef, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";

export function RateInfo({
  text,
  rate,
  children,
  align = "flex-end",
}: {
  text: string;
  rate?: number | null;
  children?: React.ReactNode;
  align?: "flex-end" | "flex-start";
}) {
  const { color } = useUiTheme();
  const anchor = useRef<View>(null);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const { width, height } = useWindowDimensions();
  const close = () => setPosition(null);
  const size = Math.min(265, width - 32);
  useEffect(() => {
    if (!position || Platform.OS !== "web") return;
    window.addEventListener("scroll", close, true);
    window.addEventListener("wheel", close, true);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("wheel", close, true);
    };
  }, [position]);
  useEffect(() => {
    setPosition(null);
  }, [width, height, text, rate]);
  return (
    <View style={{ alignItems: align }}>
      <View style={styles.row}>
        {children}
        <Pressable
          ref={anchor}
          accessibilityLabel="Información sobre la tasa de cambio"
          accessibilityRole="button"
          accessibilityState={{ expanded: !!position }}
          hitSlop={11}
          style={styles.button}
          onPress={() =>
            position
              ? close()
              : anchor.current?.measureInWindow((x, y, w, h) =>
                  setPosition({ x: x + w / 2, y: y + h / 2 }),
                )
          }
        >
          <Icon name="info" size={16} color={position ? color.action : color.muted} />
        </Pressable>
      </View>
      {position && (
        <Modal transparent animationType="none" visible onRequestClose={close}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cerrar información"
            style={{ flex: 1 }}
            onPress={close}
            onTouchMove={close}
          >
            <View
              role="tooltip"
              style={[
                styles.popover,
                {
                  width: size,
                  left: Math.min(width - size - 16, Math.max(16, position.x - size / 2)),
                  ...(position.y > height / 2
                    ? { bottom: height - position.y + 19 }
                    : { top: position.y + 19 }),
                  backgroundColor: color.surface,
                  borderColor: color.border,
                },
              ]}
            >
              <Text style={{ fontWeight: "600", color: color.text, fontSize: 14 }}>
                {rate && Number.isFinite(rate) && rate > 0
                  ? `1 USD = ${new Intl.NumberFormat("es-ES", { maximumFractionDigits: 6, useGrouping: true }).format(rate)} CUP`
                  : "Precio en CUP"}
              </Text>
              <Text style={{ fontSize: 13, lineHeight: 19, color: color.muted }}>{text}</Text>
            </View>
          </Pressable>
        </Modal>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 3 },
  button: { width: 26, height: 26, alignItems: "center", justifyContent: "center" },
  popover: {
    position: "absolute",
    gap: 5,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    elevation: 9,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
  },
});

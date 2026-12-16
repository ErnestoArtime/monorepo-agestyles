import { Icon } from "@agestyles/icons";
import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Colors } from "../constants/theme";
import { useColorScheme } from "../hooks/use-color-scheme";
import { copyDateLabel } from "../lib/copy-date";

/** «Sin conexión»: what is on screen is the last copy, with its date and a way to try again. */
export function OfflineCopyNotice({ at, onRetry }: { at: number; onRetry: () => void }) {
  const colors = Colors[useColorScheme() ?? "light"];
  return (
    <View
      accessibilityRole="alert"
      style={[styles.box, { backgroundColor: colors.cardBackground, borderColor: colors.border }]}
    >
      <Icon name="refresh" size={16} color={colors.icon} />
      <Text style={[styles.text, { color: colors.text }]}>
        Sin conexión. Ves la última copia, del {copyDateLabel(at)}.
      </Text>
      <TouchableOpacity accessibilityRole="button" onPress={onRetry} hitSlop={8}>
        <Text style={[styles.retry, { color: colors.tint }]}>Reintentar</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginHorizontal: 12,
    marginBottom: 8,
  },
  text: { flexShrink: 1, fontSize: 13, lineHeight: 18 },
  retry: { fontSize: 13, fontWeight: "700", minHeight: 24 },
});

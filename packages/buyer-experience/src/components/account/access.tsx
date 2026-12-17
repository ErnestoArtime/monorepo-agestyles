import { Icon, type IconName } from "@agestyles/icons";
import { Platform, StyleSheet, View } from "react-native";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import type { ReactNode } from "react";

export function AccessPanel({ children, icon }: { children: ReactNode; icon: IconName }) {
  const colors = Colors[useColorScheme() ?? "light"];
  return (
    <View
      style={[
        styles.panel,
        Platform.OS === "web" && { boxShadow: "0 8px 26px rgba(20,40,65,0.07)" },
        { backgroundColor: colors.cardBackground, borderColor: colors.border },
      ]}
    >
      <View style={[styles.symbol, { backgroundColor: colors.tint }]}>
        <Icon name={icon} size={24} color={colors.onTint} />
      </View>
      {children}
    </View>
  );
}

export const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === "web" ? 32 : 22,
    alignItems: "center",
  },
  panel: {
    width: "100%",
    maxWidth: 440,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 20,
    padding: 22,
    gap: 16,
  },
  nameColumns: { flexDirection: "row", gap: 12 },
  nameColumn: { flex: 1, minWidth: 0 },
  symbol: {
    alignSelf: "center",
    width: 46,
    height: 46,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  intro: { gap: 6 },
  title: {
    textAlign: "center",
    fontSize: 24,
    lineHeight: 29,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  description: { textAlign: "center", fontSize: 15, lineHeight: 21 },
  body: { textAlign: "center", fontSize: 16, lineHeight: 23 },
  form: { gap: 14 },
  error: { fontSize: 14, lineHeight: 20 },
  forgot: { fontSize: 14, fontWeight: "600", textAlign: "center", paddingVertical: 8 },
  footer: { fontSize: 14, lineHeight: 21, textAlign: "center" },
});

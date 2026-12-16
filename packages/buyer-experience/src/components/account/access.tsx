import { Icon, type IconName } from "@agestyles/icons";
import { StyleSheet, View } from "react-native";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import type { ReactNode } from "react";

export function AccessPanel({
  children,
  icon,
  compact = false,
}: {
  children: ReactNode;
  icon: IconName;
  compact?: boolean;
}) {
  const colors = Colors[useColorScheme() ?? "light"];
  return (
    <View
      style={[
        styles.panel,
        compact && styles.compactPanel,
        { backgroundColor: colors.cardBackground, borderColor: colors.border },
      ]}
    >
      {compact ? null : (
        <View style={[styles.symbol, { backgroundColor: colors.tint }]}>
          <Icon name={icon} size={24} color={colors.onTint} />
        </View>
      )}
      {children}
    </View>
  );
}

export const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: 14, paddingVertical: 22, alignItems: "center" },
  panel: {
    width: "100%",
    maxWidth: 470,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 22,
    padding: 18,
    gap: 16,
  },
  compactContent: { paddingVertical: 12 },
  compactPanel: { gap: 12 },
  compactForm: { gap: 12 },
  nameColumns: { flexDirection: "row", gap: 12 },
  nameColumn: { flex: 1, minWidth: 0 },
  symbol: {
    width: 46,
    height: 46,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  intro: { gap: 6 },
  title: { fontSize: 24, lineHeight: 29, fontWeight: "700", letterSpacing: -0.5 },
  description: { fontSize: 15, lineHeight: 21 },
  body: { fontSize: 16, lineHeight: 23 },
  form: { gap: 14 },
  error: { fontSize: 14, lineHeight: 20 },
  forgot: { fontSize: 14, fontWeight: "600", textAlign: "center", paddingVertical: 8 },
  footer: { fontSize: 14, lineHeight: 21, textAlign: "center" },
});

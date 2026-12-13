import { NotificationBell } from "@agestyles/features-notifications";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { MenuButton } from "./mobile-menu";

export function BusinessHeader({ title, children }: { title?: string; children?: ReactNode }) {
  const theme = useBusinessTheme();
  const router = useRouter();
  const { top, left, right } = useSafeAreaInsets();
  return (
    <View
      style={{
        paddingTop: Platform.OS === "web" ? 0 : top,
        paddingLeft: left,
        paddingRight: right,
        backgroundColor: theme.surface,
      }}
    >
      <View style={[styles.row, { borderBottomColor: theme.border }]}>
        <MenuButton />
        {children ?? (
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
            {title}
          </Text>
        )}
        <View style={styles.bell}>
          <NotificationBell onPress={() => router.navigate("/notifications")} />
        </View>
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 60,
    paddingVertical: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { flex: 1, paddingHorizontal: 8, fontSize: 20, fontWeight: "600" },
  bell: { width: 56, alignItems: "center" },
});

import { Icon } from "@agestyles/icons";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";

/**
 * «Sin conexión» (AG-126): shown while the last request could not reach the server. Reads
 * already retried on their own; «Reintentar» asks the server again and hides the notice when
 * it answers. Persistent until then, so it is a status bar rather than a toast.
 */
export function ConnectionNotice() {
  const { offline, checkConnection } = useBusiness();
  const theme = useBusinessTheme();
  const { bottom } = useSafeAreaInsets();
  const [checking, setChecking] = useState(false);
  if (!offline) return null;
  const styles = createStyles(theme);

  async function retry() {
    setChecking(true);
    try {
      await checkConnection();
    } finally {
      setChecking(false);
    }
  }

  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[styles.bar, { paddingBottom: Math.max(10, bottom) }]}
    >
      <Icon name="alert" size={16} color={theme.warning} />
      <Text style={styles.text}>Sin conexión. Revisa los datos móviles o el wifi.</Text>
      <Pressable
        onPress={() => void retry()}
        disabled={checking}
        accessibilityRole="button"
        accessibilityState={{ busy: checking }}
        style={({ pressed }) => [styles.action, pressed && styles.pressed]}
      >
        <Text style={styles.actionText}>{checking ? "Comprobando…" : "Reintentar"}</Text>
      </Pressable>
    </View>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    bar: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 16,
      paddingTop: 10,
      backgroundColor: theme.warningSoft,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    text: { flex: 1, color: theme.text, fontSize: 14, lineHeight: 20 },
    action: { minHeight: 44, justifyContent: "center", paddingHorizontal: 8 },
    actionText: { color: theme.action, fontSize: 14, fontWeight: "700" },
    pressed: { opacity: 0.7 },
  });

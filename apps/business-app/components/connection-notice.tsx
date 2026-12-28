import { Icon } from "@agestyles/icons";
import { usePathname, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBusiness } from "../context/business-context";
import { useSalesQueue } from "../context/sales-queue";
import { countSales } from "../lib/sales-queue";
import { useBusinessTheme } from "../hooks/use-business-theme";

/**
 * «Sin conexión» (AG-126): shown while the last request could not reach the server. Reads
 * already retried on their own; «Reintentar» asks the server again and hides the notice when
 * it answers. Persistent until then, so it is a status bar rather than a toast.
 *
 * It also says, on every page, which sales are still on this phone (AG-226).
 */
export function ConnectionNotice() {
  const { offline, checkConnection } = useBusiness();
  const { pending, review, sending, sendNow } = useSalesQueue();
  const router = useRouter();
  const pathname = usePathname();
  const theme = useBusinessTheme();
  const { bottom } = useSafeAreaInsets();
  const [checking, setChecking] = useState(false);
  // Its own page already lists them.
  const listed = pathname === "/pending-sales";
  const waiting = listed ? 0 : pending.length;
  const refused = listed ? 0 : review.length;
  if (!offline && !waiting && !refused) return null;
  const styles = createStyles(theme);

  async function retry() {
    setChecking(true);
    try {
      await checkConnection();
    } finally {
      setChecking(false);
    }
  }

  const kept = [
    waiting ? `${countSales(waiting)} por enviar` : "",
    refused ? `${countSales(refused)} por revisar` : "",
  ]
    .filter(Boolean)
    .join(" y ");
  const text = offline
    ? `Sin conexión. ${kept ? `${kept} en este teléfono.` : "Revisa los datos móviles o el wifi."}`
    : `${kept}.`;
  const openList = () => router.push("/pending-sales");
  const action = offline
    ? { label: checking ? "Comprobando…" : "Reintentar", busy: checking, run: () => void retry() }
    : waiting
      ? {
          label: sending ? "Enviando…" : "Enviar ahora",
          busy: sending,
          run: () => void sendNow(),
        }
      : { label: "Revisar", busy: false, run: openList };

  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[styles.bar, { paddingBottom: Math.max(10, bottom) }]}
    >
      <Icon name="alert" size={16} color={theme.warning} />
      {kept ? (
        <Pressable
          onPress={openList}
          accessibilityRole="button"
          accessibilityHint="Abre las ventas guardadas"
          style={({ pressed }) => [styles.list, pressed && styles.pressed]}
        >
          <Text style={styles.listText}>{text}</Text>
        </Pressable>
      ) : (
        <Text style={styles.text}>{text}</Text>
      )}
      <Pressable
        onPress={action.run}
        disabled={action.busy}
        accessibilityRole="button"
        accessibilityState={{ busy: action.busy }}
        style={({ pressed }) => [styles.action, pressed && styles.pressed]}
      >
        <Text style={styles.actionText}>{action.label}</Text>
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
    list: { flex: 1, minHeight: 44, justifyContent: "center" },
    listText: {
      color: theme.text,
      fontSize: 14,
      lineHeight: 20,
      textDecorationLine: "underline",
    },
    action: { minHeight: 44, justifyContent: "center", paddingHorizontal: 8 },
    actionText: { color: theme.action, fontSize: 14, fontWeight: "700" },
    pressed: { opacity: 0.7 },
  });

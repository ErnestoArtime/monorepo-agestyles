import { useEffect, useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { getAnalyticsConsent, setAnalyticsConsent } from "../lib/analytics-consent";
import { Colors } from "../constants/theme";
import { useColorScheme } from "../hooks/use-color-scheme";
import { publicStoreUrl } from "../config";

/**
 * Cookie banner for Tienda web (AG-59, Fase 4). Web only; native apps
 * render nothing. Only the statistics cookies need a choice: the cart, the
 * anonymous session id and the preferences are needed for the shop to work.
 * The full text is the cookie policy, a plain page of the Tienda website.
 */
export function CookieBanner() {
  const colors = Colors[useColorScheme() ?? "light"];
  const styles = createStyles(colors);
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState<"policy" | "accepted" | "rejected" | null>(null);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    let cancelled = false;
    void getAnalyticsConsent().then((consent) => {
      if (!cancelled) setVisible(consent === null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (Platform.OS !== "web" || !visible) return null;

  const choose = (value: "accepted" | "rejected") => {
    void setAnalyticsConsent(value).finally(() => setVisible(false));
  };

  return (
    <View style={styles.banner} role="region" aria-label="Cookies de estadísticas">
      <Text style={styles.text}>
        Google Analytics nos ayuda a saber qué productos y tiendas se visitan. Sus cookies solo se
        activan si aceptas.
      </Text>
      <Pressable
        accessibilityRole="link"
        onFocus={() => setFocused("policy")}
        onBlur={() => setFocused(null)}
        onPress={() => void Linking.openURL(publicStoreUrl("/cookies"))}
      >
        <Text style={[styles.link, focused === "policy" && styles.focusedLink]}>
          Política de cookies
        </Text>
      </Pressable>
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          style={[styles.choice, focused === "accepted" && styles.focusedChoice]}
          onFocus={() => setFocused("accepted")}
          onBlur={() => setFocused(null)}
          onPress={() => choose("accepted")}
        >
          <Text style={[styles.choiceText, focused === "accepted" && styles.focusedChoiceText]}>
            Aceptar
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          style={[styles.choice, focused === "rejected" && styles.focusedChoice]}
          onFocus={() => setFocused("rejected")}
          onBlur={() => setFocused(null)}
          onPress={() => choose("rejected")}
        >
          <Text style={[styles.choiceText, focused === "rejected" && styles.focusedChoiceText]}>
            Rechazar
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const createStyles = (colors: (typeof Colors)[keyof typeof Colors]) =>
  StyleSheet.create({
    banner: {
      // The root Stack flexes above this banner. Keep it in the layout so neither
      // navigation nor the bottom of a form is covered by a fixed overlay.
      alignSelf: "center",
      width: "100%",
      maxWidth: 720,
      flexShrink: 0,
      // On a short viewport or large text, the banner itself can scroll.
      maxHeight: "min(42vh, max(48px, calc(100vh - 192px)))" as unknown as number,
      overflow: "auto" as "scroll",
      paddingHorizontal: 12,
      paddingTop: 8,
      paddingBottom: "max(8px, env(safe-area-inset-bottom))" as unknown as number,
      gap: 6,
      backgroundColor: colors.cardBackground,
      borderTopColor: colors.border,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    text: { color: colors.text, fontSize: 14, lineHeight: 20 },
    link: { color: colors.tint, fontSize: 14, textDecorationLine: "underline" },
    actions: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
    choice: {
      flexGrow: 1,
      flexBasis: 0,
      minWidth: 112,
      minHeight: 44,
      borderColor: colors.tint,
      borderWidth: 1,
      paddingHorizontal: 12,
      paddingVertical: 8,
      justifyContent: "center",
      alignItems: "center",
      borderRadius: 999,
    },
    choiceText: { color: colors.tint, fontSize: 14, fontWeight: "700" },
    // Explicit, symmetric focus on both choices and the policy in either theme.
    focusedChoice: { backgroundColor: colors.tint },
    focusedChoiceText: { color: colors.onTint },
    focusedLink: { color: colors.onTint, backgroundColor: colors.tint },
  });

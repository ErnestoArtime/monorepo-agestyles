import { UpdatePreferences } from "@agestyles/app-updates";
import {
  useThemePreference,
  type ThemePreference,
} from "@agestyles/buyer-experience/context/theme-preference";
import { Icon, type IconName } from "@agestyles/icons";
import { Redirect, useRouter, type Href } from "expo-router";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Row, Section } from "../components/operation-list";
import { ScreenFrame } from "../components/screen-frame";
import { useAdmin } from "../context/admin-context";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useResponsive } from "../hooks/use-responsive";

const THEMES: { value: ThemePreference; label: string; icon: IconName }[] = [
  { value: "system", label: "Como el teléfono", icon: "monitor" },
  { value: "light", label: "Claro", icon: "sun" },
  { value: "dark", label: "Oscuro", icon: "moon" },
];

/** What belongs to this phone or browser, for a store and for the administration (AG-243). */
export default function SettingsScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const { isWideWeb } = useResponsive();
  const { seller, ready } = useBusiness();
  const { admin, adminReady } = useAdmin();
  const { preference, setPreference } = useThemePreference();
  if (!ready || !adminReady) return null;
  if (!seller && !admin) return <Redirect href={"/entrada" as Href} />;
  return (
    <ScreenFrame title="Ajustes de la app">
      <ScrollView contentContainerStyle={[styles.page, isWideWeb && styles.wide]}>
        <View style={styles.block}>
          <Text accessibilityRole="header" style={styles.title}>
            Tema
          </Text>
          <View accessibilityRole="radiogroup" accessibilityLabel="Tema" style={styles.themes}>
            {THEMES.map(({ value, label, icon }) => {
              const selected = preference === value;
              const ink = selected ? theme.action : theme.muted;
              return (
                <Pressable
                  key={value}
                  onPress={() => setPreference(value)}
                  accessibilityRole="radio"
                  accessibilityLabel={label}
                  aria-checked={selected}
                  accessibilityState={{ checked: selected }}
                  style={({ pressed }) => [
                    styles.theme,
                    selected && {
                      borderColor: theme.action,
                      backgroundColor: theme.selectedSurface,
                    },
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <Icon name={icon} size={24} color={ink} />
                  <Text style={[styles.themeText, selected && { color: theme.action }]}>
                    {value === "system" && Platform.OS === "web" ? "Como el equipo" : label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.hint}>También se usa en la Tienda de este dispositivo.</Text>
        </View>
        {seller ? (
          <Section title="Avisos">
            <Row
              icon="bellRing"
              title="Preferencias de avisos"
              detail="Qué te avisamos y cuándo un artículo está por agotarse."
              action={() => router.push("/notification-preferences")}
            />
          </Section>
        ) : null}
        <View style={styles.bleed}>
          <UpdatePreferences />
        </View>
      </ScrollView>
    </ScreenFrame>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    page: { padding: 16, gap: 20, width: "100%", maxWidth: 720, alignSelf: "center" },
    // Under its title, like the rest of the pages.
    wide: { alignSelf: "flex-start", paddingHorizontal: 0 },
    block: { gap: 10 },
    title: { color: theme.text, fontSize: 17, fontWeight: "700" },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 19 },
    themes: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    theme: {
      flexGrow: 1,
      flexBasis: 96,
      minHeight: 88,
      padding: 12,
      gap: 8,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    themeText: { color: theme.text, fontSize: 14, fontWeight: "600", textAlign: "center" },
    // The block of the updates brings its own side margins.
    bleed: { marginHorizontal: -16 },
  });

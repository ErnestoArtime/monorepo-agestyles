import { UpdatePreferences } from "@agestyles/app-updates";
import { NotificationPreferences } from "@agestyles/features-notifications";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AccountNav } from "../components/account/account-nav";
import { SignedOutNotice } from "../components/signed-out-notice";
import { Colors } from "../constants/theme";
import { useCustomer } from "../context/customer-context";
import { useColorScheme } from "../hooks/use-color-scheme";
import { useResponsive } from "../hooks/use-responsive";

export default function NotificationPreferencesScreen() {
  const { customer, loading } = useCustomer();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const { isWideWeb } = useResponsive();

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.tint} />
        <Text style={{ color: colors.icon }}>Verificando tu cuenta…</Text>
      </View>
    );
  }
  if (!customer) {
    return (
      <SignedOutNotice
        title="Inicia sesión para elegir tus avisos"
        description="Podrás decidir cómo quieres enterarte de las novedades de tus pedidos."
      />
    );
  }
  return (
    <SafeAreaView edges={["bottom"]} style={[styles.flex, { backgroundColor: colors.background }]}>
      <ScrollView keyboardShouldPersistTaps="handled">
        {isWideWeb ? (
          <View style={styles.nav}>
            <AccountNav page="preferencias" />
          </View>
        ) : null}
        <View style={[styles.content, isWideWeb && { alignSelf: "flex-start" }]}>
          <NotificationPreferences app="buyer" />
          <UpdatePreferences />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  nav: { paddingHorizontal: 16, paddingTop: 12 },
  content: { width: "100%", alignSelf: "center", maxWidth: 640 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
});

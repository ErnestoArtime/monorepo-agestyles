import { Icon } from "@agestyles/icons";
import { Button, useUiTheme } from "@agestyles/ui-native";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useCustomer } from "../context/customer-context";

/**
 * Instead of «Inicia sesión» while the saved session cannot be checked (AG-196): the person did
 * not sign out, there is just no answer. It also recovers by itself.
 */
export function SessionUnreachable() {
  const { color } = useUiTheme();
  const { checkSession } = useCustomer();
  const [checking, setChecking] = useState(false);
  return (
    <View style={[styles.box, { backgroundColor: color.background }]}>
      <View style={[styles.icon, { backgroundColor: color.warningSoft }]}>
        <Icon name="alert" size={26} color={color.warning} />
      </View>
      <Text accessibilityRole="header" style={[styles.title, { color: color.text }]}>
        No hay conexión con AgeStyles
      </Text>
      <Text style={[styles.text, { color: color.muted }]}>
        Tu sesión sigue abierta. Volveremos a cargar tu cuenta en cuanto haya conexión.
      </Text>
      <Button
        title="Reintentar"
        variant="secondary"
        loading={checking}
        onPress={() => {
          setChecking(true);
          void checkSession().finally(() => setChecking(false));
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, padding: 28, gap: 12, alignItems: "center", justifyContent: "center" },
  icon: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 20, fontWeight: "700", textAlign: "center" },
  text: { fontSize: 15, lineHeight: 22, textAlign: "center", maxWidth: 360, marginBottom: 6 },
});

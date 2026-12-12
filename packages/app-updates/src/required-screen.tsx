import { Button, useUiTheme } from "@agestyles/ui-native";
import { useState } from "react";
import { ActivityIndicator, Linking, Modal, ScrollView, Text, View } from "react-native";
import { installRequired } from "./download";
import type { requirement } from "./requirements";

export function RequiredScreen({
  rule,
  retry,
  notice,
}: {
  rule: ReturnType<typeof requirement>;
  retry: () => void;
  notice: string | null;
}) {
  const { color } = useUiTheme();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const apk = rule?.kind === "apk";
  async function update() {
    if (!rule || busy) return;
    setFailed(false);
    setBusy(true);
    try {
      if (rule.kind === "apk") await Linking.openURL(rule.url);
      else await installRequired(rule.createdAt);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal visible animationType="none" onRequestClose={() => {}}>
      <ScrollView
        style={{ backgroundColor: color.surface }}
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          alignItems: "center",
          padding: 24,
        }}
      >
        {rule ? (
          <View accessibilityViewIsModal style={{ gap: 16, maxWidth: 420, width: "100%" }}>
            <Text
              accessibilityRole="header"
              style={{ fontWeight: "700", fontSize: 26, color: color.text }}
            >
              Actualiza para continuar
            </Text>
            <Text style={{ color: color.text, fontSize: 16, lineHeight: 24 }}>
              {notice || "Esta versión ya no es compatible."}
            </Text>
            <Text style={{ color: color.muted, fontSize: 15, lineHeight: 22 }}>
              {apk
                ? "Descarga e instala la nueva versión de Android. Después, vuelve a abrir la aplicación."
                : "Al actualizar, la aplicación se reiniciará. La descarga puede consumir datos móviles."}
            </Text>
            {failed && (
              <Text accessibilityRole="alert" style={{ color: color.error }}>
                No se pudo actualizar. Comprueba tu conexión e inténtalo de nuevo.
              </Text>
            )}
            <Button
              title={apk ? "Descargar APK" : "Actualizar y reiniciar"}
              loading={busy}
              onPress={() => void update()}
            />
            <Button
              title="Volver a comprobar"
              variant="secondary"
              disabled={busy}
              onPress={retry}
            />
          </View>
        ) : (
          <ActivityIndicator color={color.action} accessibilityLabel="Comprobando versión" />
        )}
      </ScrollView>
    </Modal>
  );
}

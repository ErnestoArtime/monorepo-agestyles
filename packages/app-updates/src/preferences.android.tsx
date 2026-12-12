import { colors } from "@agestyles/design-tokens";
import { useState, useEffect } from "react";
import { View, Text, Switch, useColorScheme } from "react-native";
import { allowed, info, savePreference } from "./download.android";

export function UpdatePreferences() {
  const theme = colors[useColorScheme() === "dark" ? "dark" : "light"];
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!info) return;
    let active = true;
    void allowed()
      .then((value) => {
        if (active) setEnabled(value);
      })
      .catch(() => {
        if (active) setError("No se pudo leer la preferencia.");
      });
    return () => {
      active = false;
    };
  }, []);
  if (!info || !process.env.EXPO_PUBLIC_MOBILE_CONFIG_URL) return null;
  async function change(value: boolean) {
    if (saving) return;
    setSaving(true);
    try {
      await savePreference(value);
      setEnabled(value);
      setError("");
    } catch {
      setError("No se pudo guardar el cambio. Inténtalo otra vez.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <View style={{ padding: 20, gap: 10, backgroundColor: theme.surface }}>
      <Text
        accessibilityRole="header"
        style={{ fontWeight: "600", fontSize: 18, color: theme.text }}
      >
        Actualizaciones
      </Text>
      {!info.embedded && info.channel === "pilot" ? (
        <Text accessibilityRole="text" style={{ color: theme.text, fontWeight: "600" }}>
          Actualización piloto instalada
        </Text>
      ) : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Text style={{ flex: 1, color: theme.text }}>Descargar automáticamente por Wi-Fi</Text>
        <Switch
          accessibilityLabel="Descargar automáticamente por Wi-Fi"
          value={enabled === true}
          disabled={enabled === null || saving}
          onValueChange={change}
        />
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={{ color: theme.error }}>
          {error}
        </Text>
      ) : null}
      <Text style={{ color: theme.text }}>
        Los cambios descargados se aplican al volver a abrir la aplicación.
      </Text>
      <Text selectable style={{ color: theme.muted }}>
        Versión {info.embedded ? "incluida en la APK" : "descargada"} · {info.channel}{" "}
        {info.date?.toLocaleDateString("es-ES")}
      </Text>
      <Text selectable style={{ color: theme.muted }}>
        Compatibilidad · {info.runtime}
      </Text>
      {info.id ? (
        <Text selectable style={{ color: theme.muted }}>
          Actualización · {info.id}
        </Text>
      ) : null}
    </View>
  );
}

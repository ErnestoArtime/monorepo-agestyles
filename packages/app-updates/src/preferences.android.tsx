import type { DownloadMode } from "./network-policy";
import { colors } from "@agestyles/design-tokens";
import { useState, useEffect } from "react";
import { View, Text, Pressable, useColorScheme } from "react-native";
import { readPreference, info, savePreference } from "./download.android";

export function UpdatePreferences() {
  const theme = colors[useColorScheme() === "dark" ? "dark" : "light"];
  const [enabled, setEnabled] = useState<DownloadMode | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!info) return;
    let active = true;
    void readPreference()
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
  async function change(value: DownloadMode) {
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
      <Text style={{ color: theme.text }}>Descargas automáticas</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Descargas automáticas">
        {(
          [
            ["auto", "Wi-Fi y datos móviles"],
            ["wifi", "Solo Wi-Fi"],
            ["off", "Desactivadas"],
          ] as const
        ).map(([mode, label]) => (
          <Pressable
            key={mode}
            accessibilityRole="radio"
            accessibilityState={{ checked: enabled === mode, disabled: saving || enabled === null }}
            disabled={saving || enabled === null}
            onPress={() => void change(mode)}
            style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12 }}
          >
            <View
              style={{
                width: 20,
                height: 20,
                borderRadius: 10,
                borderWidth: 2,
                borderColor: theme.text,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {enabled === mode && (
                <View
                  style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: theme.text }}
                />
              )}
            </View>
            <Text style={{ color: theme.text, flex: 1 }}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {enabled === "auto" && (
        <Text style={{ color: theme.muted }}>
          Las descargas pueden consumir varios MB de tu plan de datos.
        </Text>
      )}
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

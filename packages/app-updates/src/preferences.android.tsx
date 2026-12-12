import type { DownloadMode } from "./network-policy";
import { Card, useToast, useUiTheme } from "@agestyles/ui-native";
import { Icon } from "@agestyles/icons";
import { nativeApplicationVersion } from "expo-application";
import { useState, useEffect } from "react";
import { View, Text, Pressable } from "react-native";
import { readPreference, info, savePreference } from "./download.android";

export function UpdatePreferences() {
  const { color: theme } = useUiTheme();
  const toast = useToast();
  const [enabled, setEnabled] = useState<DownloadMode | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!info) return;
    let active = true;
    void readPreference()
      .then((value) => {
        if (active) setEnabled(value);
      })
      .catch(() => {
        if (active) toast.show("No se pudo leer la preferencia.", "error");
      });
    return () => {
      active = false;
    };
  }, [toast]);
  if (!info || !process.env.EXPO_PUBLIC_MOBILE_CONFIG_URL) return null;
  async function change(value: DownloadMode) {
    if (saving) return;
    setSaving(true);
    try {
      await savePreference(value);
      setEnabled(value);
      toast.show("Preferencia de descarga guardada");
    } catch {
      toast.show("No se pudo guardar el cambio. Inténtalo otra vez.", "error");
    } finally {
      setSaving(false);
    }
  }
  return (
    <View style={{ paddingHorizontal: 16, paddingBottom: 36, gap: 12 }}>
      <Text
        accessibilityRole="header"
        style={{ fontWeight: "700", fontSize: 19, color: theme.text }}
      >
        Actualizaciones
      </Text>
      <Card style={{ gap: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ padding: 10, borderRadius: 12, backgroundColor: theme.selectedSurface }}>
            <Icon name="refresh" size={20} color={theme.action} />
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Text selectable style={{ color: theme.text, fontWeight: "600", fontSize: 16 }}>
              Versión {nativeApplicationVersion}
            </Text>
            <Text style={{ color: theme.muted, fontSize: 13, lineHeight: 19 }}>
              {info.embedded || !info.date
                ? "Versión incluida en la aplicación"
                : "Actualizada el " +
                  info.date.toLocaleDateString("es-ES", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })}
            </Text>
          </View>
        </View>
        <View style={{ height: 1, backgroundColor: theme.border }} />
        <Text style={{ color: theme.text, fontWeight: "600", fontSize: 15 }}>
          Descargas automáticas
        </Text>
        <View accessibilityRole="radiogroup" accessibilityLabel="Descargas automáticas">
          {(
            [
              ["auto", "Wi-Fi y datos móviles"],
              ["wifi", "Solo Wi-Fi"],
              ["off", "Desactivadas"],
            ] as const
          ).map(([mode, label]) => {
            const checked = enabled === mode;
            return (
              <Pressable
                key={mode}
                accessibilityRole="radio"
                accessibilityState={{ checked, disabled: saving || enabled === null }}
                disabled={saving || enabled === null}
                onPress={() => void change(mode)}
                style={({ pressed }) => ({
                  minHeight: 48,
                  paddingHorizontal: 12,
                  borderRadius: 10,
                  flexDirection: "row",
                  gap: 8,
                  alignItems: "center",
                  backgroundColor: checked || pressed ? theme.selectedSurface : "transparent",
                })}
              >
                <Text
                  style={{
                    flex: 1,
                    fontSize: 15,
                    fontWeight: checked ? "600" : "400",
                    color: checked ? theme.action : theme.text,
                  }}
                >
                  {label}
                </Text>
                {checked && <Icon name="check" size={19} color={theme.action} />}
              </Pressable>
            );
          })}
        </View>
        <Text style={{ color: theme.muted, fontSize: 13, lineHeight: 19 }}>
          {enabled === "off"
            ? "No se descargarán mejoras automáticamente."
            : enabled === "auto"
              ? "Puede consumir datos móviles. Los cambios se aplican al volver a abrir la app."
              : "Los cambios se aplican al volver a abrir la app."}
        </Text>
      </Card>
    </View>
  );
}

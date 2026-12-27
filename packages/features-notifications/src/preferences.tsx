import {
  CHANNEL_LABELS,
  GROUP_HINTS,
  GROUP_LABELS,
  getNotificationPreferences,
  groupPreferences,
  setNotificationPreferences,
  type NotificationChannel,
  type NotificationGroup,
  type PreferenceRow,
} from "@agestyles/api-client/notifications";
import { GROUP_ICONS } from "./group-icons";
import { Icon } from "@agestyles/icons";
import { AppSwitch, Button, Card, useToast, useUiTheme } from "@agestyles/ui-native";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Linking, Platform, StyleSheet, Text, View } from "react-native";
import { useNotifications } from "./provider";
import { usePushRegistration, type AppName, type PushStatus } from "./push";

const WEB = Platform.OS === "web";
const PUSH_COPY: Record<PushStatus, string> = {
  checking: "Comprobando este dispositivo…",
  unsupported: WEB
    ? "Este navegador no admite avisos. En iPhone, añade la web a la pantalla de inicio y ábrela desde su icono."
    : "Los avisos en el móvil solo están disponibles en la app instalada de Android o iOS.",
  unconfigured: "Los avisos aún no están disponibles en esta versión.",
  denied: WEB
    ? "Has bloqueado las notificaciones. Actívalas en los permisos del sitio de tu navegador."
    : "Has bloqueado las notificaciones. Actívalas en los ajustes del dispositivo.",
  undetermined: "Recibe un aviso cuando haya novedades, aunque no tengas la app abierta.",
  granted: "Las notificaciones están permitidas, pero este dispositivo aún no está activado.",
  failed: "No pudimos comprobar la activación.",
  unconfirmed: "Este dispositivo ya se registró. No pudimos renovar la confirmación.",
  registered: "Los avisos están activados en este dispositivo.",
};

/**
 * Settings: this device's push permission and, per group, whether to be told on the phone
 * or by email. The inbox itself is always on, and account/security notices cannot be turned off.
 */
export function NotificationPreferences({ app }: { app: AppName }) {
  const { sessionKey } = useNotifications();
  return <Preferences key={sessionKey} app={app} />;
}
function Preferences({ app }: { app: AppName }) {
  const writing = useRef(false);
  const [saving, setSaving] = useState(false);
  const { color } = useUiTheme();
  const { fetcher, scope } = useNotifications();
  const push = usePushRegistration(app);
  const [rows, setRows] = useState<PreferenceRow[]>([]);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const toast = useToast();

  const load = useCallback(async () => {
    setPhase("loading");
    try {
      setRows(await getNotificationPreferences(fetcher, scope));
      setPhase("ready");
    } catch {
      setPhase("error");
    }
  }, [fetcher, scope]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggle(group: NotificationGroup, channel: NotificationChannel, enabled: boolean) {
    if (writing.current) return;
    writing.current = true;
    setSaving(true);
    const previous = rows;

    setRows((current) =>
      current.map((row) =>
        row.group === group && row.channel === channel ? { ...row, enabled } : row,
      ),
    );
    try {
      setRows(await setNotificationPreferences(fetcher, scope, [{ group, channel, enabled }]));
    } catch {
      setRows(previous);
      toast.show("No se pudo guardar el cambio. Inténtalo de nuevo.", "error");
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  const groups = groupPreferences(rows);
  const retry = push.status === "failed" || push.status === "unconfirmed";
  const canAsk = retry || push.status === "undetermined" || push.status === "granted";

  return (
    <View style={styles.container}>
      <Text style={[styles.intro, { color: color.muted }]}>Elige dónde recibir cada aviso.</Text>

      <Card style={styles.card}>
        {push.status === "registered" ? (
          <View style={styles.pushHead}>
            <Icon name="bell" size={19} color={color.action} />
            <Text style={[styles.cardTitle, { color: color.text, flex: 1 }]}>Avisos activados</Text>
            <Button
              title="Desactivar"
              variant="secondary"
              loading={push.busy}
              onPress={() => void push.disable()}
            />
          </View>
        ) : (
          <>
            <View style={styles.pushHead}>
              <Icon name="bell" size={20} color={color.action} />
              <Text style={[styles.cardTitle, { color: color.text }]}>
                Avisos en este dispositivo
              </Text>
            </View>
            <Text
              style={[styles.cardText, { color: color.muted }]}
              accessibilityLiveRegion="polite"
            >
              {PUSH_COPY[push.status]}
            </Text>
            {retry && (
              <Text style={[styles.cardText, { color: color.muted }]}>
                {push.reason} Puedes seguir consultando tu bandeja.
              </Text>
            )}
            {canAsk ? (
              <Button
                title={retry ? "Reintentar" : "Activar avisos"}
                loading={push.busy}
                onPress={() => void push.enable()}
              />
            ) : null}
            {push.status === "denied" && !WEB ? (
              <Button
                title="Abrir ajustes"
                variant="secondary"
                onPress={() => void Linking.openSettings()}
              />
            ) : null}
          </>
        )}
      </Card>

      {phase === "loading" ? (
        <View style={styles.center} accessibilityLiveRegion="polite">
          <ActivityIndicator color={color.action} />
          <Text style={[styles.cardText, { color: color.muted }]}>Cargando tus preferencias…</Text>
        </View>
      ) : null}

      {phase === "error" ? (
        <View style={styles.center} accessibilityLiveRegion="polite">
          <Text style={[styles.cardText, { color: color.error }]}>
            No se pudieron cargar tus preferencias.
          </Text>
          <Button title="Reintentar" variant="secondary" onPress={() => void load()} />
        </View>
      ) : null}

      {phase === "ready" && groups.length > 0 && (
        <Card style={styles.card}>
          {groups.map((entry, index) => (
            <View
              key={entry.group}
              style={[
                styles.group,
                index > 0 && { borderTopWidth: 1, borderTopColor: color.border },
              ]}
            >
              <View style={styles.pushHead}>
                <Icon name={GROUP_ICONS[entry.group] ?? "bell"} size={18} color={color.action} />
                <Text style={[styles.cardTitle, { color: color.text, flex: 1 }]}>
                  {GROUP_LABELS[entry.group]}
                </Text>
              </View>
              <Text style={[styles.cardText, { color: color.muted }]}>
                {GROUP_HINTS[entry.group]}
              </Text>
              <View style={styles.channels}>
                {entry.channels.map((channel) => (
                  <View
                    key={channel}
                    style={[styles.switchRow, { backgroundColor: color.quietSurface }]}
                  >
                    <Text style={[styles.switchLabel, { color: color.text }]}>
                      {channel === "push" ? "Móvil" : "Correo"}
                    </Text>
                    <AppSwitch
                      disabled={saving}
                      value={entry[channel]}
                      onValueChange={(value) => void toggle(entry.group, channel, value)}
                      accessibilityLabel={
                        GROUP_LABELS[entry.group] + ": " + CHANNEL_LABELS[channel].toLowerCase()
                      }
                    />
                  </View>
                ))}
              </View>
            </View>
          ))}
        </Card>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 18, gap: 10 },
  intro: { fontSize: 14, lineHeight: 21, marginBottom: 4 },
  card: { gap: 6, paddingHorizontal: 14, paddingVertical: 8 },
  group: { paddingTop: 12, gap: 6 },
  channels: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pushHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardTitle: { flexShrink: 1, fontSize: 16, fontWeight: "700" },
  cardText: { fontSize: 13, lineHeight: 19 },
  center: { alignItems: "center", gap: 10, padding: 24 },
  switchRow: {
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 9,
    flexGrow: 1,
    flexBasis: 120,
    marginBottom: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  switchLabel: { flex: 1, fontSize: 14 },
});

import {
  pricesMode,
  type DeliveryMode,
  type DeliverySettings,
  type StoreDelivery,
} from "@agestyles/api-client/delivery";
import { AppSwitch } from "@agestyles/ui-native";
import { Link, Stack } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import {
  DeliveryTariffEditor,
  draftToBody,
  tariffToDraft,
  type TariffDraft,
} from "../components/delivery-tariff-editor";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { useUnsaved } from "../hooks/use-unsaved";
import { serverMessage } from "../lib/admin";

type Response = {
  settings: DeliverySettings;
  store: StoreDelivery;
  has_location: boolean;
  can_edit: boolean;
};

const MODE_NAME: Record<DeliveryMode, string> = {
  fixed: "con un precio fijo por tienda",
  municipality: "por municipio",
  distance: "por distancia",
};

/**
 * «Entrega a domicilio» of the store (AG-77): the marketplace's way of pricing delivery and,
 * when the administration allows it, the store's own amounts for it.
 */
export default function StoreDeliveryScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const [data, setData] = useState<Response | null>(null);
  const [useOwn, setUseOwn] = useState(false);
  const [tariff, setTariff] = useState<TariffDraft>(tariffToDraft());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();

  const unsaved = useUnsaved([useOwn, tariff], Boolean(data));
  const { reset } = unsaved;
  const show = useCallback(
    (response: Response) => {
      setData(response);
      reset();
      setUseOwn(response.store.use_own);
      setTariff(tariffToDraft(response.store.use_own ? response.store : response.settings));
    },
    [reset],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      show(await request<Response>("/vendor/agestyles/delivery"));
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo cargar la entrega a domicilio."));
    } finally {
      setLoading(false);
    }
  }, [request, show]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    setSaving(true);
    setError("");
    try {
      show(
        await request<Response>("/vendor/agestyles/delivery", "POST", {
          use_own: useOwn,
          ...draftToBody(tariff),
        }),
      );
      setNotice("Precios de entrega guardados.");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudieron guardar los precios de entrega."));
    } finally {
      setSaving(false);
    }
  }

  const mode = data?.settings.mode ?? "fixed";
  const editable = Boolean(data?.can_edit && data.settings.allow_store_prices);

  return (
    <OperationList
      title="Entrega a domicilio"
      subtitle="Cuánto cobra tu tienda por llevar los pedidos a domicilio."
      loading={loading && !data}
      error={error}
      onRefresh={() => void load()}
      save={editable ? { dirty: unsaved.dirty, saving, onSave: () => void save() } : undefined}
    >
      <Stack.Screen options={{ title: "Entrega a domicilio" }} />
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {data ? (
        <>
          <Section icon="info" title="Cómo se calcula en el marketplace">
            <View style={styles.form}>
              <Text style={styles.label}>La entrega se calcula {MODE_NAME[mode]}.</Text>
              {mode === "fixed" ? (
                <Text style={styles.hint}>
                  Tu entrega a domicilio cuesta lo que indica tu opción de envío.
                </Text>
              ) : null}
              {mode === "distance" && !data.has_location ? (
                <Text accessibilityRole="alert" style={styles.warning}>
                  Tu tienda aún no tiene ubicación en el mapa, así que no se puede calcular la
                  distancia y los compradores no verán la entrega a domicilio.{" "}
                  <Link href="/store-info" style={styles.link}>
                    Marcar mi ubicación
                  </Link>
                </Text>
              ) : null}
              {!data.settings.allow_store_prices && mode !== "fixed" ? (
                <Text style={styles.hint}>
                  La administración fija los precios de entrega; ahora no puedes cambiarlos.
                </Text>
              ) : null}
            </View>
          </Section>

          {mode !== "fixed" ? (
            <Section title={editable && useOwn ? "Tus precios" : "Precios del marketplace"}>
              <View style={styles.form}>
                {data.settings.allow_store_prices ? (
                  <View style={styles.switchRow}>
                    <View style={styles.switchText}>
                      <Text style={styles.label}>Usar mis propios precios</Text>
                      <Text style={styles.hint}>
                        Si no, tu tienda cobra los precios del marketplace.
                      </Text>
                    </View>
                    <AppSwitch
                      accessibilityLabel="Usar mis propios precios"
                      value={useOwn}
                      disabled={!editable}
                      onValueChange={(value) => {
                        setUseOwn(value);
                        setTariff(tariffToDraft(value ? data.store : data.settings));
                      }}
                    />
                  </View>
                ) : null}
                {editable && useOwn && !pricesMode(mode, data.store) ? (
                  <Text style={styles.warning}>
                    Todavía no has guardado precios{" "}
                    {mode === "distance" ? "por distancia" : "por municipio"}: mientras tanto se
                    cobran los del marketplace.
                  </Text>
                ) : null}
                <DeliveryTariffEditor
                  mode={mode}
                  value={tariff}
                  onChange={setTariff}
                  editable={editable && useOwn}
                />
              </View>
            </Section>
          ) : null}
        </>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    form: { padding: 14, gap: 12 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    label: { color: theme.text, fontSize: 15, fontWeight: "600" },
    warning: { color: theme.error, fontSize: 14, lineHeight: 20 },
    link: { color: theme.action, fontWeight: "600" },
    switchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    switchText: { flex: 1, gap: 2 },
    actions: { marginVertical: 12, alignItems: "flex-start" },
  });

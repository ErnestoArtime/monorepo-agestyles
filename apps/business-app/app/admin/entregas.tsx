import type { DeliveryMode, DeliverySettings } from "@agestyles/api-client/delivery";
import { AppSwitch, Button, PillGroup, useDialog } from "@agestyles/ui-native";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import {
  DeliveryTariffEditor,
  draftToBody,
  tariffToDraft,
  type TariffDraft,
} from "../../components/delivery-tariff-editor";
import { OperationList, Section } from "../../components/operation-list";
import { useAdmin } from "../../context/admin-context";
import { useNotice } from "../../hooks/use-notice";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { adminError, serverMessage } from "../../lib/admin";

type Options = { total: number; calculated: number; fixed: number };
type Response = { settings: DeliverySettings; options: Options };

const MODES: { value: DeliveryMode; label: string }[] = [
  { value: "fixed", label: "Precio fijo" },
  { value: "municipality", label: "Por municipio" },
  { value: "distance", label: "Por distancia" },
];

const MODE_HELP: Record<DeliveryMode, string> = {
  fixed:
    "Cada tienda cobra el precio fijo de su opción «Entrega a domicilio». Es como funciona hoy.",
  municipality: "El precio depende del municipio de La Habana donde se entrega.",
  distance: "El precio depende de los kilómetros entre la tienda y el punto marcado en el mapa.",
};

/**
 * Administración → «Entregas» (AG-77): how home delivery is priced for the whole marketplace —
 * fixed per store, by municipality or by distance — whether stores may set their own amounts,
 * and applying the rules to every store's home delivery option.
 */
export default function DeliveryScreen() {
  const theme = useBusinessTheme();
  const dialog = useDialog();
  const styles = createStyles(theme);
  const { adminRequest } = useAdmin();
  const [data, setData] = useState<Response | null>(null);
  const [mode, setMode] = useState<DeliveryMode>("fixed");
  const [allowStore, setAllowStore] = useState(false);
  const [tariff, setTariff] = useState<TariffDraft>(tariffToDraft());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();

  const show = useCallback((response: Response) => {
    setData(response);
    setMode(response.settings.mode);
    setAllowStore(response.settings.allow_store_prices);
    setTariff(tariffToDraft(response.settings));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      show(await adminRequest<Response>("/admin/agestyles/delivery"));
    } catch (cause) {
      setError(adminError(cause, "No se pudo cargar la configuración de entregas."));
    } finally {
      setLoading(false);
    }
  }, [adminRequest, show]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    setSaving(true);
    setError("");
    try {
      const response = await adminRequest<Response>("/admin/agestyles/delivery", "POST", {
        mode,
        allow_store_prices: allowStore,
        ...draftToBody(tariff),
      });
      show(response);
      setNotice(
        response.options.calculated < response.options.total && mode !== "fixed"
          ? "Guardado. Aplícalo a las tiendas para que empiece a usarse."
          : "Configuración de entregas guardada.",
      );
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar. Revisa los precios."));
    } finally {
      setSaving(false);
    }
  }

  async function switchOptions(action: "apply" | "restore") {
    const ok = await dialog.confirm(
      action === "apply"
        ? {
            tone: "warning",
            icon: "truck",
            title: "¿Aplicar estas reglas a todas las tiendas?",
            message:
              "Todas las entregas a domicilio pasarán a calcularse con ellas. Las opciones de recogida no cambian." +
              (data?.settings.mode === "distance"
                ? " Las tiendas que no han marcado su ubicación en el mapa dejarán de ofrecer entrega a domicilio hasta que lo hagan."
                : ""),
            confirmLabel: "Aplicar reglas",
          }
        : {
            tone: "warning",
            icon: "truck",
            title: "¿Volver al precio fijo?",
            message: "Las entregas a domicilio vuelven a su precio fijo de siempre.",
            confirmLabel: "Volver al precio fijo",
          },
    );
    if (!ok) return;
    setSaving(true);
    setError("");
    try {
      const { options } = await adminRequest<{ options: Options & { changed: number } }>(
        "/admin/agestyles/delivery/options",
        "POST",
        { action },
      );
      setData((current) => (current ? { ...current, options } : current));
      setNotice(
        action === "apply"
          ? `Aplicado a ${options.changed} entregas a domicilio.`
          : `Restauradas ${options.changed} entregas a precio fijo.`,
      );
    } catch (cause) {
      setError(adminError(cause, "No se pudo cambiar las entregas de las tiendas."));
    } finally {
      setSaving(false);
    }
  }

  const pending = data ? data.options.total - data.options.calculated : 0;

  return (
    <OperationList
      title="Entregas"
      subtitle="Cuánto cuesta la entrega a domicilio en La Habana: por tienda, por municipio o por distancia."
      loading={loading && !data}
      error={error}
      onRefresh={() => void load()}
      dirty={
        Boolean(data) &&
        JSON.stringify([mode, allowStore, tariff]) !==
          JSON.stringify([
            data!.settings.mode,
            data!.settings.allow_store_prices,
            tariffToDraft(data!.settings),
          ])
      }
    >
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {data ? (
        <>
          <Section title="Cómo se calcula">
            <View style={styles.form}>
              <PillGroup
                accessibilityLabel="Cálculo de la entrega"
                value={mode}
                onChange={setMode}
                options={MODES}
              />
              <Text style={styles.hint}>{MODE_HELP[mode]}</Text>
              {mode !== "fixed" ? (
                <View style={styles.switchRow}>
                  <View style={styles.switchText}>
                    <Text style={styles.label}>Las tiendas pueden poner sus propios precios</Text>
                    <Text style={styles.hint}>
                      Si lo permites, cada tienda puede sustituir estos importes por los suyos desde
                      Negocio.
                    </Text>
                  </View>
                  <AppSwitch
                    accessibilityLabel="Las tiendas pueden poner sus propios precios"
                    value={allowStore}
                    onValueChange={setAllowStore}
                  />
                </View>
              ) : null}
            </View>
          </Section>

          {mode !== "fixed" ? (
            <Section
              title={mode === "municipality" ? "Precio por municipio" : "Precio por distancia"}
            >
              <View style={styles.form}>
                <DeliveryTariffEditor mode={mode} value={tariff} onChange={setTariff} />
              </View>
            </Section>
          ) : null}

          <View style={styles.actions}>
            <Button title="Guardar" loading={saving} onPress={() => void save()} />
          </View>

          <Section icon="truck" title="Entregas de las tiendas">
            <View style={styles.form}>
              <Text style={styles.label}>
                {data.options.total
                  ? `${data.options.calculated} de ${data.options.total} entregas a domicilio usan estas reglas.`
                  : "Todavía no hay tiendas con entrega a domicilio."}
              </Text>
              <Text style={styles.hint}>
                Para que el modo elegido se use, las entregas a domicilio de las tiendas deben
                aplicarse a estas reglas. También hay que repetirlo cuando entra una tienda nueva.
                En modo «Precio fijo» se conserva el precio de cada tienda y se puede volver atrás
                cuando quieras.
              </Text>
              <View style={styles.inline}>
                {pending > 0 && data.settings.mode !== "fixed" ? (
                  <Button
                    title={`Aplicar a ${pending} entregas`}
                    loading={saving}
                    onPress={() => void switchOptions("apply")}
                  />
                ) : null}
                {data.options.calculated > 0 ? (
                  <Button
                    title="Volver a precios fijos"
                    variant="secondary"
                    loading={saving}
                    onPress={() => void switchOptions("restore")}
                  />
                ) : null}
              </View>
            </View>
          </Section>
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
    switchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    switchText: { flex: 1, gap: 2 },
    actions: { marginVertical: 12, alignItems: "flex-start" },
    inline: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  });

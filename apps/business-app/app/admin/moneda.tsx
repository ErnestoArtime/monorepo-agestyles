import { AppSwitch } from "@agestyles/ui-native";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { OperationList, Section } from "../../components/operation-list";
import { useAdmin } from "../../context/admin-context";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { useNotice } from "../../hooks/use-notice";
import { useUnsaved } from "../../hooks/use-unsaved";
import { adminError, serverMessage } from "../../lib/admin";

type Response = {
  settings: { allow_store_rates: boolean };
  platform: { rate: number; source: string; updated_at: string } | null;
};

/**
 * Administración → «Moneda» (AG-78): the platform's CUP rate (from elTOQUE) and whether stores
 * may fix their own rate inside the ±25 % band. USD stays the accounting currency.
 */
export default function CurrencyAdminScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { adminRequest } = useAdmin();
  const [data, setData] = useState<Response | null>(null);
  const [allow, setAllow] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();

  const unsaved = useUnsaved([allow], Boolean(data));
  const { reset } = unsaved;
  const show = useCallback(
    (response: Response) => {
      setData(response);
      reset();
      setAllow(response.settings.allow_store_rates);
    },
    [reset],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      show(await adminRequest<Response>("/admin/agestyles/currency"));
    } catch (cause) {
      setError(adminError(cause, "No se pudo cargar la configuración de moneda."));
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
      show(
        await adminRequest<Response>("/admin/agestyles/currency", "POST", {
          allow_store_rates: allow,
        }),
      );
      setNotice("Configuración de moneda guardada.");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <OperationList
      title="Moneda"
      subtitle="Precios en USD y CUP: la tasa de la plataforma y lo que pueden hacer las tiendas."
      loading={loading && !data}
      error={error}
      onRefresh={() => void load()}
      save={{ dirty: unsaved.dirty, saving, onSave: () => void save() }}
    >
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {data ? (
        <>
          <Section first icon="chart" title="Tasa de la plataforma">
            <View style={styles.form}>
              {data.platform ? (
                <>
                  <Text style={{ color: theme.text, fontSize: 26, fontWeight: "700" }}>
                    {data.platform.rate} CUP por USD
                  </Text>
                  <Text style={styles.hint}>
                    Fuente: {data.platform.source}. Actualizada el{" "}
                    {new Date(data.platform.updated_at).toLocaleString("es-ES")}. Se sincroniza sola
                    con elTOQUE; el USD sigue siendo la moneda contable (precios, comisiones y
                    planes).
                  </Text>
                </>
              ) : (
                <Text accessibilityRole="alert" style={styles.warning}>
                  Todavía no hay tasa. Mientras tanto los precios se muestran solo en USD.
                </Text>
              )}
            </View>
          </Section>

          <Section icon="store" title="Tasa propia de cada tienda">
            <View style={styles.form}>
              <View style={styles.switchRow}>
                <View style={styles.switchText}>
                  <Text style={styles.label}>Las tiendas pueden fijar su tasa</Text>
                  <Text style={styles.hint}>
                    Cada tienda puede usar la tasa de la plataforma con un ajuste, o una tasa propia
                    dentro de ±25 % de la de la plataforma. Si lo apagas, todas vuelven a la de la
                    plataforma (sus valores se conservan).
                  </Text>
                </View>
                <AppSwitch
                  accessibilityLabel="Las tiendas pueden fijar su tasa"
                  value={allow}
                  onValueChange={setAllow}
                />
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
    warning: { color: theme.error, fontSize: 14, lineHeight: 20 },
    switchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    switchText: { flex: 1, gap: 2 },
    actions: { marginVertical: 12, alignItems: "flex-start" },
  });

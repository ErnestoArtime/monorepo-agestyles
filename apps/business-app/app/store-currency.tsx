import { AppSwitch, PillGroup } from "@agestyles/ui-native";
import { Link, Stack } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { useUnsaved } from "../hooks/use-unsaved";
import { serverMessage } from "../lib/admin";
import { plainNumber } from "../lib/amounts";

type Settings = {
  follow_platform: boolean;
  adjust_pct: number;
  cup_per_usd: number | null;
  rounding: number;
};
type Response = {
  platform_rate: number | null;
  allow_store_rates: boolean;
  settings: Settings;
  effective: { rate: number; basis: "platform" | "platform_adjusted" | "store" } | null;
  band_pct: number;
  can_edit: boolean;
};

const ROUNDING = [
  { value: "1", label: "1" },
  { value: "5", label: "5" },
  { value: "10", label: "10" },
  { value: "50", label: "50" },
  { value: "100", label: "100" },
];
const BASIS = {
  platform: "la tasa de la plataforma",
  platform_adjusted: "la tasa de la plataforma con tu ajuste",
  store: "tu tasa",
} as const;
/** As it is written in a field: «727,5». */
const typed = (value: number) => String(value).replace(".", ",");
const number = (text: string) => Number(text.replace(",", "."));

/**
 * «Moneda y tasa» (AG-78): the rate this store uses to show and charge prices in CUP. It follows
 * the platform's rate (with an optional adjustment) or, if the administration allows it, a rate
 * of its own inside a ±25 % band. The amount a buyer pays is rounded to the chosen step.
 */
export default function StoreCurrencyScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const [data, setData] = useState<Response | null>(null);
  const [own, setOwn] = useState(false);
  const [adjust, setAdjust] = useState("0");
  const [rate, setRate] = useState("");
  const [rounding, setRounding] = useState("5");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [, setNotice] = useNotice();

  const unsaved = useUnsaved([own, adjust, rate, rounding], Boolean(data));
  const { reset } = unsaved;
  const show = useCallback(
    (response: Response) => {
      setData(response);
      reset();
      setOwn(!response.settings.follow_platform);
      setAdjust(typed(response.settings.adjust_pct));
      setRate(response.settings.cup_per_usd ? typed(response.settings.cup_per_usd) : "");
      setRounding(String(response.settings.rounding));
    },
    [reset],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      show(await request<Response>("/vendor/agestyles/currency"));
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo cargar la moneda y la tasa."));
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
        await request<Response>("/vendor/agestyles/currency", "POST", {
          follow_platform: !own,
          adjust_pct: own ? 0 : number(adjust || "0"),
          cup_per_usd: own ? number(rate) : null,
          rounding: Number(rounding),
        }),
      );
      setNotice("Moneda y tasa guardadas.");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar la tasa."));
    } finally {
      setSaving(false);
    }
  }

  const platform = data?.platform_rate ?? null;
  const band = data?.band_pct ?? 25;
  const low = platform ? Math.round(platform * (1 - band / 100) * 100) / 100 : null;
  const high = platform ? Math.round(platform * (1 + band / 100) * 100) / 100 : null;
  const editable = Boolean(data?.can_edit && platform);
  const sample = data?.effective ? Math.round(10 * data.effective.rate) : null;

  return (
    <OperationList
      title="Moneda y tasa"
      subtitle="Con qué tasa tu tienda muestra y cobra los precios en pesos cubanos (CUP)."
      loading={loading && !data}
      error={error}
      onRefresh={() => void load()}
      save={editable ? { dirty: unsaved.dirty, saving, onSave: () => void save() } : undefined}
    >
      <Stack.Screen options={{ title: "Moneda y tasa" }} />
      {data ? (
        <>
          {data.can_edit ? null : (
            <Text style={styles.hint}>
              Solo el propietario o la administración de la tienda puede cambiar la tasa.
            </Text>
          )}
          <Section icon="chart" title="Tasa de hoy">
            <View style={styles.form}>
              {platform ? (
                <Text style={styles.label}>
                  Tasa de la plataforma: {plainNumber(platform)} CUP por USD
                </Text>
              ) : (
                <Text accessibilityRole="alert" style={styles.warning}>
                  La plataforma todavía no tiene una tasa. Los precios se muestran solo en USD.
                </Text>
              )}
              {data.effective ? (
                <Text style={styles.hint}>
                  Tu tienda usa {BASIS[data.effective.basis]}: {plainNumber(data.effective.rate)}{" "}
                  CUP por USD
                  {sample ? ` (10 USD = ${plainNumber(sample)} CUP)` : ""}.
                </Text>
              ) : null}
              <Text style={styles.hint}>
                Tus precios siguen en USD; el importe en CUP se calcula con esta tasa y, al hacer un
                pedido, queda fijado 24 horas para que el comprador sepa cuánto pagar.
              </Text>
            </View>
          </Section>

          <Section icon="settings" title="Cómo fijar tu tasa">
            <View style={styles.form}>
              {data.allow_store_rates ? (
                <View style={styles.switchRow}>
                  <View style={styles.switchText}>
                    <Text style={styles.label}>Fijar mi propia tasa</Text>
                    <Text style={styles.hint}>
                      {platform
                        ? `Si no, tu tienda sigue la de la plataforma. Debe estar entre ${plainNumber(low!)} y ${plainNumber(high!)} CUP (±${band} %).`
                        : "Podrás fijarla cuando la plataforma tenga su tasa, que marca entre qué valores puede estar."}
                    </Text>
                  </View>
                  <AppSwitch
                    accessibilityLabel="Fijar mi propia tasa"
                    value={own}
                    disabled={!editable}
                    onValueChange={setOwn}
                  />
                </View>
              ) : (
                <Text style={styles.hint}>
                  La administración no permite fijar una tasa propia por ahora: tu tienda sigue la
                  de la plataforma.
                </Text>
              )}
              {own && data.allow_store_rates ? (
                <View style={styles.field}>
                  <Text style={styles.label}>Mi tasa (CUP por 1 USD)</Text>
                  <TextInput
                    value={rate}
                    editable={editable}
                    keyboardType="decimal-pad"
                    placeholder={platform ? typed(platform) : "0"}
                    placeholderTextColor={theme.muted}
                    accessibilityLabel="Mi tasa en CUP por USD"
                    onChangeText={setRate}
                    style={styles.input}
                  />
                </View>
              ) : (
                <View style={styles.field}>
                  <Text style={styles.label}>Ajuste sobre la plataforma (%)</Text>
                  <TextInput
                    value={adjust}
                    editable={editable}
                    keyboardType="numbers-and-punctuation"
                    placeholder="0"
                    placeholderTextColor={theme.muted}
                    accessibilityLabel="Ajuste en porcentaje sobre la tasa de la plataforma"
                    onChangeText={setAdjust}
                    style={styles.input}
                  />
                  <Text style={styles.hint}>
                    Por ejemplo 2 suma un 2 %; −2 lo resta. Máximo ±{band} %.
                  </Text>
                </View>
              )}
            </View>
          </Section>

          <Section icon="creditCard" title="Redondeo del importe a cobrar">
            <View style={styles.form}>
              <PillGroup
                accessibilityLabel="Redondeo del importe en CUP"
                value={rounding}
                onChange={setRounding}
                options={ROUNDING.map((option) => ({ ...option, disabled: !editable }))}
              />
              <Text style={styles.hint}>
                Los importes en CUP que paga el comprador se redondean a múltiplos de {rounding}{" "}
                CUP. La tasa no se redondea.
              </Text>
            </View>
          </Section>

          <Section icon="tag" title="Precios fijos por artículo">
            <View style={styles.form}>
              <Text style={styles.hint}>
                Si quieres cobrar un artículo a un precio redondo en CUP, fíjalo aparte: no sigue la
                tasa.
              </Text>
              <Link href="/cup-prices" style={styles.link}>
                Fijar precios en CUP
              </Link>
            </View>
          </Section>
        </>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    form: { padding: 14, gap: 12 },
    field: { gap: 6 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    link: { color: theme.action, fontSize: 15, fontWeight: "600", paddingVertical: 10 },
    label: { color: theme.text, fontSize: 15, fontWeight: "600" },
    warning: { color: theme.error, fontSize: 14, lineHeight: 20 },
    switchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    switchText: { flex: 1, gap: 2 },
    actions: { marginVertical: 12, alignItems: "flex-start" },
    input: { ...theme.field, paddingVertical: 10, maxWidth: 220 },
  });

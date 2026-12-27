import { DEFAULT_PERCENT, couponLabel, type CouponKind } from "@agestyles/api-client/coupons";
import { Button } from "@agestyles/ui-native";
import { Stack } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { serverMessage } from "../lib/admin";

type Coupon = {
  code: string;
  kind: CouponKind;
  value: number;
  min_subtotal: number | null;
  starts_at: string | null;
  ends_at: string | null;
  max_uses: number | null;
  per_buyer: number;
  active: boolean;
  used: number;
};
type Response = { coupons: Coupon[]; can_edit: boolean };

const EMPTY = {
  code: "",
  kind: "percent" as CouponKind,
  value: String(DEFAULT_PERCENT),
  min_subtotal: "",
  ends_at: "",
  max_uses: "",
  per_buyer: "1",
};

const DAY = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Havana" });
/** The day a coupon ends, as the store typed it: in La Habana. */
const day = (iso: string | null) => (iso ? DAY.format(new Date(iso)) : null);
const finished = (coupon: Coupon) =>
  coupon.ends_at && new Date(coupon.ends_at) < new Date()
    ? " · vencido"
    : coupon.max_uses !== null && coupon.used >= coupon.max_uses
      ? " · agotado"
      : "";

/**
 * «Cupones» (AG-80): discount codes of this store. A coupon only discounts this store's own
 * products; the buyer types the code in the cart. The rules are checked on the server.
 */
export default function StoreCouponsScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const [data, setData] = useState<Response | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState(EMPTY);
  const [notice, setNotice] = useNotice();

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await request<Response>("/vendor/agestyles/coupons"));
    } catch (cause) {
      setError(serverMessage(cause, "No se pudieron cargar los cupones."));
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    void load();
  }, [load]);

  async function create() {
    if (draft.ends_at.trim() && draft.ends_at.trim() < DAY.format(new Date())) {
      setError("La fecha de fin ya pasó. Escribe otra o déjala vacía.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      setData(
        await request<Response>("/vendor/agestyles/coupons", "POST", {
          code: draft.code,
          kind: draft.kind,
          value: draft.value,
          min_subtotal: draft.min_subtotal,
          ends_at: draft.ends_at,
          max_uses: draft.max_uses,
          per_buyer: draft.per_buyer,
        }),
      );
      setDraft(EMPTY);
      setNotice("Cupón creado.");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo crear el cupón."));
    } finally {
      setSaving(false);
    }
  }

  async function toggle(coupon: Coupon) {
    setError("");
    try {
      setData(
        await request<Response>("/vendor/agestyles/coupons", "POST", {
          code: coupon.code,
          active: !coupon.active,
        }),
      );
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo cambiar el cupón."));
    }
  }

  const field = (
    label: string,
    key: keyof typeof EMPTY,
    options: { placeholder?: string; keyboard?: "default" | "decimal-pad" | "number-pad" } = {},
  ) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={draft[key]}
        onChangeText={(text) => setDraft({ ...draft, [key]: text })}
        keyboardType={options.keyboard ?? "default"}
        autoCapitalize={key === "code" ? "characters" : "none"}
        placeholder={options.placeholder}
        placeholderTextColor={theme.muted}
        accessibilityLabel={label}
        style={styles.input}
      />
    </View>
  );

  return (
    <OperationList
      title="Cupones"
      subtitle="Códigos de descuento para los productos de tu tienda."
      loading={loading && !data}
      error={error}
      onRefresh={() => void load()}
      dirty={JSON.stringify(draft) !== JSON.stringify(EMPTY)}
    >
      <Stack.Screen options={{ title: "Cupones" }} />
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {data ? (
        <>
          <Section icon="tag" title="Tus cupones">
            <View style={styles.form}>
              {data.coupons.length === 0 ? (
                <Text style={styles.hint}>
                  Aún no tienes cupones. Crea uno abajo y compártelo con tus clientes.
                </Text>
              ) : (
                data.coupons.map((coupon) => (
                  <View key={coupon.code} style={styles.coupon}>
                    <View style={styles.couponText}>
                      <Text style={styles.label}>
                        {coupon.code}
                        {coupon.active ? finished(coupon) : " · en pausa"}
                      </Text>
                      <Text style={styles.hint}>
                        {couponLabel(coupon)}
                        {coupon.min_subtotal !== null ? ` · desde ${coupon.min_subtotal} USD` : ""}
                        {day(coupon.ends_at) ? ` · hasta ${day(coupon.ends_at)}` : ""}
                      </Text>
                      <Text style={styles.hint}>
                        {coupon.used} {coupon.used === 1 ? "uso" : "usos"}
                        {coupon.max_uses !== null ? ` de ${coupon.max_uses}` : ""} ·{" "}
                        {coupon.per_buyer === 1
                          ? "1 uso por comprador"
                          : `${coupon.per_buyer} usos por comprador`}
                      </Text>
                    </View>
                    {data.can_edit ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => void toggle(coupon)}
                        style={styles.toggle}
                      >
                        <Text style={styles.toggleText}>
                          {coupon.active ? "Pausar" : "Reanudar"}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                ))
              )}
            </View>
          </Section>

          {data.can_edit ? (
            <Section icon="plus" title="Crear un cupón">
              <View style={styles.form}>
                {field("Código", "code", { placeholder: "p. ej. BIENVENIDA5" })}
                <View style={styles.kinds}>
                  {(["percent", "fixed"] as const).map((kind) => (
                    <Pressable
                      key={kind}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: draft.kind === kind }}
                      onPress={() =>
                        setDraft({
                          ...draft,
                          kind,
                          value: kind === "percent" ? String(DEFAULT_PERCENT) : "",
                        })
                      }
                      style={[styles.kind, draft.kind === kind && styles.kindSelected]}
                    >
                      <Text style={styles.label}>
                        {kind === "percent" ? "Porcentaje (%)" : "Monto (USD)"}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                {field(draft.kind === "percent" ? "Descuento (%)" : "Descuento (USD)", "value", {
                  keyboard: "decimal-pad",
                })}
                {field("Compra mínima en tu tienda (USD, opcional)", "min_subtotal", {
                  keyboard: "decimal-pad",
                })}
                {field("Válido hasta (AAAA-MM-DD, opcional)", "ends_at", {
                  placeholder: "2026-12-31",
                })}
                {field("Máximo de usos en total (opcional)", "max_uses", {
                  keyboard: "number-pad",
                })}
                {field("Usos por comprador", "per_buyer", { keyboard: "number-pad" })}
                <Text style={styles.hint}>
                  El cupón solo descuenta tus productos, nunca los de otras tiendas ni el envío. Por
                  defecto cada comprador lo usa una vez.
                </Text>
                <View style={styles.actions}>
                  <Button
                    title={saving ? "Creando…" : "Crear cupón"}
                    disabled={saving || !draft.code.trim()}
                    onPress={() => void create()}
                  />
                </View>
              </View>
            </Section>
          ) : (
            <Text style={styles.hint}>
              Solo el titular o quien gestiona la tienda puede crear cupones.
            </Text>
          )}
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
    field: { gap: 6 },
    input: theme.field,
    actions: { alignItems: "flex-start" },
    coupon: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      padding: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    couponText: { flex: 1, gap: 2 },
    toggle: { paddingVertical: 8, paddingHorizontal: 10 },
    toggleText: { color: theme.action, fontWeight: "600", fontSize: 14 },
    kinds: { flexDirection: "row", gap: 8 },
    kind: {
      flex: 1,
      padding: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: "center",
    },
    kindSelected: { borderColor: theme.action, borderWidth: 2 },
  });

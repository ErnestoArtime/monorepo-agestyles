import {
  LIMIT_KEYS,
  LIMIT_LABEL,
  MODULES,
  MODULE_GROUP_LABEL,
  PAYMENT_STATUS_LABEL,
  PERIOD_LABEL,
  limitLabel,
  planPriceLabel,
  type Limits,
  type ModuleGroup,
  type ModuleKey,
  type PayCurrency,
  type Period,
  type PlanPayment,
  type StoreAccess,
} from "@agestyles/api-client/plans";
import { Icon } from "@agestyles/icons";
import { support } from "@agestyles/buyer-experience/config";
import { AppSwitch, Button, PillGroup } from "@agestyles/ui-native";
import { Stack } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking, StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme, type BusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { usePlan } from "../hooks/use-plan";
import { serverMessage } from "../lib/admin";
import { amountLabel, plainNumber } from "../lib/amounts";

const GROUPS = Object.keys(MODULE_GROUP_LABEL) as ModuleGroup[];

type Charge = { usd: number; cup: number | null };
type Payable = {
  id: string;
  name: string;
  description: string;
  modules: ModuleKey[];
  limits: Limits;
  monthly: Charge;
  annual: Charge;
};
type StorePlan = {
  access: StoreAccess;
  payable: Payable[];
  cup_rate: number | null;
  /** False while every store sets one fixed price: that module gives nothing (AG-304). */
  own_delivery_rates?: boolean;
  billing: { usd_instructions: string; cup_instructions: string };
  payments: PlanPayment[];
  credit_months: number;
  hidden_products: number;
  keep: string[];
  can_edit: boolean;
};
type Product = { id: string; title: string; status: string };

/** «12 dic 2026». */
const dateLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
const daysUntil = (iso: string) =>
  Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));

/**
 * «Mi plan» (AG-82): what the store's plan includes, its limits, how long it lasts and how to pay
 * it. When a paid plan runs out the store has «Gratis» and, month after month without paying,
 * its products above the limit are hidden; here it sees that and chooses which to keep. Paying is
 * reported with «Ya pagué» and confirmed by AgeStyles.
 */
export default function MyPlanScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const { reload: reloadAccess } = usePlan();
  const [data, setData] = useState<StorePlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [, setNotice] = useNotice();
  const [busy, setBusy] = useState(false);
  const [planId, setPlanId] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>("monthly");
  const [currency, setCurrency] = useState<PayCurrency>("cup");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [products, setProducts] = useState<Product[] | null>(null);
  const [keep, setKeep] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const next = await request<StorePlan>("/vendor/agestyles/plan");
      setData(next);
      setKeep(next.keep);
      setPlanId((current) => current ?? next.payable[0]?.id ?? null);
      void reloadAccess();
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo cargar tu plan."));
    } finally {
      setLoading(false);
    }
  }, [request, reloadAccess]);

  useEffect(() => {
    void load();
  }, [load]);

  const access = data?.access;
  const chosen = data?.payable.find((plan) => plan.id === planId) ?? null;
  const charge = chosen ? chosen[period] : null;
  const amount = charge ? (currency === "usd" ? charge.usd : charge.cup) : null;
  const pending = data?.payments.find((payment) => payment.status === "pending");
  const hiding = !!access && (access.expired || (data?.hidden_products ?? 0) > 0);

  useEffect(() => {
    if (!hiding || products) return;
    request<{ products: Product[] }>("/vendor/products?fields=id,title,status&limit=500")
      .then((result) => setProducts(result.products))
      .catch(() => setProducts([]));
  }, [hiding, products, request]);

  async function pay() {
    if (!chosen) return;
    setBusy(true);
    setError("");
    try {
      setData(
        await request<StorePlan>("/vendor/agestyles/plan/payments", "POST", {
          plan_id: chosen.id,
          period,
          currency,
          reference,
          note,
        }),
      );
      setReference("");
      setNote("");
      setNotice("Pago enviado. AgeStyles lo confirmará y te avisará.");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo enviar el pago."));
    } finally {
      setBusy(false);
    }
  }

  async function saveKeep() {
    setBusy(true);
    setError("");
    try {
      setData(
        await request<StorePlan>("/vendor/agestyles/plan/keep", "POST", { product_ids: keep }),
      );
      setNotice("Guardado. Esos productos son los últimos que se ocultarían.");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar."));
    } finally {
      setBusy(false);
    }
  }

  const instructions =
    currency === "usd" ? data?.billing.usd_instructions : data?.billing.cup_instructions;
  const limitProducts = access?.limits.products ?? null;

  return (
    <OperationList
      title="Mi plan"
      subtitle="Lo que incluye tu tienda, sus límites y cómo pagarlo."
      loading={loading && !data}
      error={error}
      onRefresh={() => void load()}
    >
      <Stack.Screen options={{ title: "Mi plan" }} />
      {data && access ? (
        <>
          <Section icon="store" title="Tu plan">
            <View style={styles.block}>
              <Text style={styles.name}>{access.plan.name}</Text>
              {access.plan.description ? (
                <Text style={styles.hint}>{access.plan.description}</Text>
              ) : null}
              {!access.unrestricted && !access.expired ? (
                <Text style={styles.label}>{planPriceLabel(access.plan)}</Text>
              ) : null}
              {access.expired && access.ends_at ? (
                <View style={styles.alert} accessibilityRole="alert">
                  <Text style={styles.alertTitle}>
                    Tu plan {access.expired_plan?.name ?? ""} venció el {dateLabel(access.ends_at)}
                  </Text>
                  <Text style={styles.text}>
                    {access.unpaid_month <= 1
                      ? "Ahora tienes las funciones del plan Gratis. Si no pagas, el mes que viene se ocultará la mitad de los productos que pasan del límite."
                      : access.unpaid_month === 2
                        ? "Se ocultó la mitad de los productos que pasan del límite. El mes que viene se ocultarán todos los que pasan."
                        : "Se ocultaron los productos que pasan del límite."}{" "}
                    Al pagar, todo vuelve a verse en el momento. No se borra nada.
                  </Text>
                </View>
              ) : null}
              {!access.expired && access.ends_at ? (
                <Text style={styles.hint}>
                  {access.plan.id === "prueba"
                    ? `Prueba: te quedan ${daysUntil(access.ends_at)} días (hasta el ${dateLabel(access.ends_at)}).`
                    : `Vigente hasta el ${dateLabel(access.ends_at)}.`}
                </Text>
              ) : null}
              {data.credit_months > 0 ? (
                <Text style={styles.success}>
                  Tienes {data.credit_months} {data.credit_months === 1 ? "mes" : "meses"} gratis
                  por invitar negocios: se suman a tu próximo pago.
                </Text>
              ) : null}
              <Text style={styles.hint}>
                El catálogo, los pedidos, el inventario, la información de la tienda, el equipo y
                compartir tu tienda están siempre incluidos.
              </Text>
            </View>
          </Section>

          {data.payable.length && !access.unrestricted ? (
            <Section icon="creditCard" title="Pagar mi plan">
              <View style={styles.block}>
                {pending ? (
                  <Text style={styles.text}>
                    Tienes un pago por revisar ({amountLabel(pending.amount, pending.currency)},
                    ref. {pending.reference}). Te avisaremos cuando AgeStyles lo confirme.
                  </Text>
                ) : !data.can_edit ? (
                  <Text style={styles.hint}>
                    Solo el propietario o la administración de la tienda puede pagar el plan.
                  </Text>
                ) : (
                  <>
                    <Text style={styles.label}>Plan</Text>
                    <PillGroup
                      accessibilityLabel="Plan a pagar"
                      options={data.payable.map((plan) => ({ value: plan.id, label: plan.name }))}
                      value={planId}
                      onChange={setPlanId}
                    />
                    {chosen?.description ? (
                      <Text style={styles.hint}>{chosen.description}</Text>
                    ) : null}
                    <Text style={styles.label}>Periodo</Text>
                    <PillGroup
                      accessibilityLabel="Periodo"
                      options={(["monthly", "annual"] as Period[]).map((value) => ({
                        value,
                        label: value === "annual" ? "Anual (2 meses gratis)" : PERIOD_LABEL[value],
                      }))}
                      value={period}
                      onChange={setPeriod}
                    />
                    <Text style={styles.label}>Moneda</Text>
                    <PillGroup
                      accessibilityLabel="Moneda"
                      options={[
                        {
                          value: "cup" as PayCurrency,
                          label: "CUP",
                          disabled: charge?.cup === null,
                        },
                        { value: "usd" as PayCurrency, label: "USD" },
                      ]}
                      value={currency}
                      onChange={setCurrency}
                    />
                    {amount !== null && amount !== undefined ? (
                      <Text style={styles.amount}>
                        {amountLabel(amount, currency)}
                        {currency === "cup" && data.cup_rate
                          ? ` · tasa ${plainNumber(data.cup_rate)} CUP por USD`
                          : ""}
                      </Text>
                    ) : (
                      <Text style={styles.hint}>
                        Ahora no hay tasa para pagar en CUP. Paga en USD o vuelve más tarde.
                      </Text>
                    )}
                    <Text style={styles.text}>
                      {instructions?.trim() || "Antes de pagar, pídenos los datos de la cuenta."}
                    </Text>
                    <Text style={styles.text}>
                      ¿Dudas con el pago? Escríbenos a{" "}
                      <Text
                        accessibilityRole="link"
                        style={styles.link}
                        onPress={() =>
                          void Linking.openURL(
                            `mailto:${support.email}?subject=${encodeURIComponent("Pago de mi plan")}`,
                          ).catch(() => undefined)
                        }
                      >
                        {support.email}
                      </Text>
                      .
                    </Text>
                    <View style={styles.field}>
                      <Text style={styles.label}>Referencia del pago</Text>
                      <TextInput
                        value={reference}
                        onChangeText={setReference}
                        placeholder="Número de la transferencia"
                        placeholderTextColor={theme.muted}
                        accessibilityLabel="Referencia del pago"
                        style={styles.input}
                      />
                    </View>
                    <View style={styles.field}>
                      <Text style={styles.label}>Nota (opcional)</Text>
                      <TextInput
                        value={note}
                        onChangeText={setNote}
                        placeholder="Desde qué cuenta o teléfono pagaste"
                        placeholderTextColor={theme.muted}
                        accessibilityLabel="Nota del pago"
                        style={styles.input}
                      />
                    </View>
                    <View style={styles.actions}>
                      <Button
                        title={busy ? "Enviando…" : "Ya pagué"}
                        disabled={busy || reference.trim().length < 3 || amount === null}
                        onPress={() => void pay()}
                      />
                    </View>
                  </>
                )}
              </View>
            </Section>
          ) : null}

          {hiding && limitProducts !== null ? (
            <Section title="Productos que se mantienen visibles">
              <View style={styles.block}>
                <Text style={styles.hint}>
                  Tu plan muestra hasta {limitProducts} productos. Marca los que no quieres que se
                  oculten; del resto se ocultan primero los menos vistos.
                  {data.hidden_products
                    ? ` Ahora hay ${data.hidden_products} ocultos por el plan.`
                    : ""}
                </Text>
                {products === null ? (
                  <Text style={styles.hint}>Cargando productos…</Text>
                ) : (
                  products.map((product) => {
                    const on = keep.includes(product.id);
                    return (
                      <View key={product.id} style={styles.switchRow}>
                        <Text style={[styles.text, styles.switchText]} numberOfLines={2}>
                          {product.title}
                        </Text>
                        <AppSwitch
                          value={on}
                          disabled={!data.can_edit || (!on && keep.length >= limitProducts)}
                          onValueChange={(value) =>
                            setKeep(
                              value
                                ? [...keep, product.id]
                                : keep.filter((id) => id !== product.id),
                            )
                          }
                          accessibilityLabel={`Mantener visible ${product.title}`}
                        />
                      </View>
                    );
                  })
                )}
                {data.can_edit ? (
                  <View style={styles.actions}>
                    <Button
                      variant="secondary"
                      title={busy ? "Guardando…" : `Guardar (${keep.length} de ${limitProducts})`}
                      disabled={busy}
                      onPress={() => void saveKeep()}
                    />
                  </View>
                ) : null}
              </View>
            </Section>
          ) : null}

          <Section icon="sliders" title="Límites">
            <View style={styles.block}>
              {LIMIT_KEYS.map((key) => (
                <View key={key} style={styles.line}>
                  <Text style={styles.text}>{LIMIT_LABEL[key]}</Text>
                  <Text style={styles.label}>{limitLabel(access.limits[key])}</Text>
                </View>
              ))}
            </View>
          </Section>

          {GROUPS.map((group) => (
            <Section key={group} title={MODULE_GROUP_LABEL[group]}>
              <View style={styles.block}>
                {MODULES.filter(
                  ({ key, group: own }) =>
                    own === group && (key !== "delivery" || data.own_delivery_rates),
                ).map((module) => {
                  const included = access.modules.includes(module.key);
                  return (
                    <View
                      key={module.key}
                      style={styles.module}
                      accessible
                      accessibilityLabel={`${module.label}: ${included ? "incluido" : "no incluido"}`}
                    >
                      <Icon
                        name={included ? "check" : "minus"}
                        size={18}
                        color={included ? theme.success : theme.muted}
                      />
                      <View style={styles.moduleText}>
                        <Text style={[styles.text, !included && styles.off]}>{module.label}</Text>
                        <Text style={styles.hint}>
                          {included ? module.description : "No incluido en tu plan."}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            </Section>
          ))}

          {data.payments.length ? (
            <Section title="Pagos">
              <View style={styles.block}>
                {data.payments.map((payment) => (
                  <View key={payment.id} style={styles.line}>
                    <Text style={[styles.text, styles.switchText]}>
                      {dateLabel(payment.created_at)} ·{" "}
                      {amountLabel(payment.amount, payment.currency)} ·{" "}
                      {PERIOD_LABEL[payment.period]}
                      {payment.reason ? ` · ${payment.reason}` : ""}
                    </Text>
                    <Text style={styles.label}>{PAYMENT_STATUS_LABEL[payment.status]}</Text>
                  </View>
                ))}
              </View>
            </Section>
          ) : null}
        </>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: BusinessTheme) =>
  StyleSheet.create({
    block: { padding: 14, gap: 10 },
    name: { color: theme.text, fontSize: 22, fontWeight: "700" },
    label: { color: theme.text, fontSize: 15, fontWeight: "600" },
    amount: { color: theme.text, fontSize: 20, fontWeight: "700" },
    text: { color: theme.text, fontSize: 15, lineHeight: 21 },
    success: { color: theme.successText, fontSize: 14, lineHeight: 20 },
    off: { color: theme.muted },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    alert: {
      gap: 6,
      padding: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.error,
      backgroundColor: theme.surface,
    },
    alertTitle: { color: theme.error, fontSize: 15, fontWeight: "700" },
    line: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
    module: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
    moduleText: { flex: 1, gap: 2 },
    link: { color: theme.action, fontWeight: "600" },
    field: { gap: 6, maxWidth: 440 },
    input: theme.field,
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    switchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    switchText: { flex: 1 },
  });

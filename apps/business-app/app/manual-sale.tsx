import { AppSwitch, BottomSheet, Button, StatusBadge } from "@agestyles/ui-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { hasPermission, OperationList, Row, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import {
  commissionError,
  lineTitle,
  MANUAL_SALES,
  manualSaleText,
  money,
  PAYMENT_LABEL,
  SALE_STATUS_LABEL,
  type ManualSale,
} from "../lib/commissions";
import { dateTime } from "../lib/admin";
import { saleCustomerName } from "../lib/customers";
import { shareText } from "../lib/order-share";

/** One manual sale (AG-252): what was sold, to whom, sharing it and annulling it. */
export default function ManualSaleScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const { request, seller, member } = useBusiness();
  const [sale, setSale] = useState<ManualSale | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [, setNotice] = useNotice();
  const [annulling, setAnnulling] = useState(false);
  const [restock, setRestock] = useState(true);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const path = `${MANUAL_SALES}/${encodeURIComponent(id ?? "")}`;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    if (!id) {
      setSale(null);
      setLoading(false);
      return setError("Falta saber qué venta quieres ver. Ábrela desde Pedidos.");
    }
    try {
      setSale((await request<{ manual_sale: ManualSale }>(path)).manual_sale);
    } catch (cause) {
      setSale(null);
      setError(commissionError(cause, "No se pudo abrir esta venta."));
    } finally {
      setLoading(false);
    }
  }, [id, path, request]);
  useEffect(() => {
    void load();
  }, [load]);

  async function share() {
    if (!sale) return;
    try {
      const done = await shareText(manualSaleText(sale, seller?.name));
      if (done) setNotice(done);
    } catch {
      setNotice("No se pudo compartir el resumen.");
    }
  }

  async function annul() {
    if (saving) return;
    setSaving(true);
    setProblem("");
    try {
      const { manual_sale } = await request<{ manual_sale: ManualSale }>(`${path}/cancel`, "POST", {
        restock,
        note: reason.trim() || undefined,
      });
      setSale(manual_sale);
      setAnnulling(false);
      setNotice(
        manual_sale.restocked
          ? "Venta anulada. Las unidades han vuelto al inventario."
          : "Venta anulada.",
      );
    } catch (cause) {
      setProblem(commissionError(cause, "No se pudo anular la venta. Vuelve a intentarlo."));
    } finally {
      setSaving(false);
    }
  }

  const commission = sale?.lines.reduce((sum, line) => sum + line.commission, 0) ?? 0;
  const units = sale?.lines.reduce((sum, line) => sum + line.quantity, 0) ?? 0;
  const reversed = sale?.status === "reversed";

  return (
    <OperationList
      title="Venta manual"
      subtitle=""
      loading={loading}
      error={error}
      isEmpty={false}
      onRefresh={id ? () => void load() : undefined}
    >
      {!sale && !loading ? (
        <Button
          variant="secondary"
          title="Ir a Pedidos"
          onPress={() => router.replace("/(tabs)/orders")}
          style={styles.start}
        />
      ) : null}
      {sale ? (
        <>
          <Section first icon="shoppingCart" title={money(sale.total)}>
            <View style={styles.block}>
              <StatusBadge
                label={SALE_STATUS_LABEL[sale.status]}
                tone={reversed ? "neutral" : "success"}
              />
              <Text style={styles.text}>
                {[dateTime(sale.created_at), PAYMENT_LABEL[sale.payment_method], sale.seller].join(
                  " · ",
                )}
              </Text>
              {sale.note ? <Text style={styles.text}>{sale.note}</Text> : null}
              {sale.reversed_at ? (
                <Text style={styles.muted}>
                  Anulada el {dateTime(sale.reversed_at)}
                  {sale.reversed_by ? ` por ${sale.reversed_by}` : ""}.{" "}
                  {sale.restocked
                    ? "Las unidades volvieron al inventario."
                    : "Las unidades no volvieron al inventario."}
                </Text>
              ) : null}
              <Button
                icon="share"
                variant="secondary"
                title="Compartir resumen"
                onPress={() => void share()}
              />
            </View>
          </Section>
          <Section title="Artículos">
            {sale.lines.map((line, index) => (
              <Row
                key={index}
                title={lineTitle(line)}
                detail={[`${money(line.unit_price)} por unidad`, line.sku]
                  .filter(Boolean)
                  .join(" · ")}
                trailing={money(line.quantity * line.unit_price)}
              />
            ))}
            {sale.has_agent && commission > 0 ? (
              <Row title="Comisión del gestor" trailing={money(commission)} />
            ) : null}
          </Section>
          {sale.customer ? (
            <Section title="Cliente">
              <Row
                icon="user"
                title={saleCustomerName(sale.customer)}
                action={
                  hasPermission(member, "orders")
                    ? () =>
                        router.push({
                          pathname: "/store-customer",
                          params: { key: sale.customer!.key },
                        })
                    : undefined
                }
              />
            </Section>
          ) : null}
          {sale.can_cancel ? (
            <Section title="Anular la venta">
              <View style={styles.block}>
                <Text style={styles.muted}>
                  Si el cliente devuelve la compra o la registraste por error.
                </Text>
                <Button
                  variant="secondary"
                  title="Anular venta"
                  onPress={() => {
                    setRestock(true);
                    setReason("");
                    setProblem("");
                    setAnnulling(true);
                  }}
                />
              </View>
            </Section>
          ) : null}
        </>
      ) : null}
      <BottomSheet
        visible={annulling}
        editor
        onClose={() => {
          if (!saving) setAnnulling(false);
        }}
        title={`¿Anular la venta de ${money(sale?.total)}?`}
        footer={
          <Button
            title="Anular venta"
            loading={saving}
            onPress={() => void annul()}
            style={styles.grow}
          />
        }
      >
        <View style={styles.form}>
          <Text style={styles.text}>
            Dejará de contar como ingreso
            {commission > 0
              ? ` y su comisión (${money(commission)}) se descontará del saldo del gestor`
              : ""}
            . No se puede deshacer.
          </Text>
          <View style={styles.switch}>
            <View style={styles.grow}>
              <Text style={styles.label}>Devolver las unidades al inventario</Text>
              <Text style={styles.muted}>
                {units === 1 ? "1 unidad volverá" : `${units} unidades volverán`} al almacén del que{" "}
                {units === 1 ? "salió" : "salieron"}.
              </Text>
            </View>
            <AppSwitch
              value={restock}
              onValueChange={setRestock}
              disabled={saving}
              accessibilityLabel="Devolver las unidades al inventario"
            />
          </View>
          <TextInput
            value={reason}
            onChangeText={setReason}
            maxLength={300}
            editable={!saving}
            accessibilityLabel="Motivo"
            placeholder="Motivo (opcional)"
            placeholderTextColor={theme.placeholderText}
            style={theme.field}
          />
          {problem ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {problem}
            </Text>
          ) : null}
        </View>
      </BottomSheet>
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    block: { padding: 14, gap: 10, alignItems: "stretch" },
    form: { gap: 16 },
    grow: { flex: 1 },
    start: { alignSelf: "flex-start" },
    switch: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
    label: { color: theme.text, fontSize: 15, fontWeight: "600" },
    text: { color: theme.text, fontSize: 15, lineHeight: 21 },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    error: { color: theme.error, fontSize: 14, lineHeight: 20 },
  });

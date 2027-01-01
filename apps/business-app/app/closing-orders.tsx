import { explainError } from "@agestyles/api-client/error-cause";
import { Button, PillGroup, StatusBadge, useDialog } from "@agestyles/ui-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking, StyleSheet, Text, TextInput, View } from "react-native";
import { ManagementPanel } from "../components/management-list";
import { OperationList } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { useResponsive } from "../hooks/use-responsive";
import { money, serverMessage, shortDate } from "../lib/admin";

type Stage = "pending" | "preparing" | "ready" | "dispatched" | "partial";
type Order = {
  id: string;
  display_id: number;
  created_at: string;
  stage: Stage;
  payment: string;
  total: number;
  currency_code: string;
  buyer: string;
  phone: string | null;
  address: string | null;
  items: { id: string; title: string; variant: string | null; quantity: number }[];
};
type Data = {
  store: { name: string; reason: string | null };
  can_cancel: boolean;
  orders: Order[];
};

const STAGE: Record<Stage, { label: string; next: string }> = {
  pending: { label: "Sin preparar", next: "Empezar a preparar" },
  preparing: { label: "En preparación", next: "Marcar como listo" },
  ready: { label: "Listo", next: "Marcar como despachado" },
  dispatched: { label: "Despachado", next: "Marcar como entregado" },
  partial: { label: "Entrega parcial", next: "Preparar lo que falta" },
};
const METHODS = [
  { value: "cash", label: "Efectivo" },
  { value: "transfer", label: "Transferencia" },
  { value: "other", label: "Otro" },
];

/**
 * What a suspended store can still do (AG-253): finish the orders it had, so its buyers are not
 * left waiting. It sells nothing new; the API only answers this for a suspended store.
 */
export default function ClosingOrdersScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const dialog = useDialog();
  const { isWideWeb } = useResponsive();
  const router = useRouter();
  const { tienda } = useLocalSearchParams<{ tienda?: string }>();
  const { ready, sellers, requestFor } = useBusiness();
  const id = typeof tienda === "string" ? tienda : "";
  const mine = sellers.some((store) => store.id === id);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();
  const [asking, setAsking] = useState<{ order: Order; what: "cancel" | "collect" } | null>(null);
  const [reason, setReason] = useState("");
  const [method, setMethod] = useState<string | null>(null);

  useEffect(() => {
    if (ready && !mine) router.replace("/entrada");
  }, [mine, ready, router]);

  const load = useCallback(async () => {
    if (!mine) return;
    setLoading(true);
    setError("");
    try {
      setData(await requestFor<Data>(id, "/vendor/agestyles/closing-orders"));
    } catch (cause) {
      setError(serverMessage(cause, "No se pudieron cargar los pedidos."));
    } finally {
      setLoading(false);
    }
  }, [id, mine, requestFor]);
  useEffect(() => {
    void load();
  }, [load]);

  async function act(order: Order, action: string, body: object, done: string) {
    setBusy(order.id);
    setError("");
    try {
      await requestFor(id, `/vendor/agestyles/closing-orders/${order.id}/${action}`, "POST", body);
      setAsking(null);
      setNotice(done);
      await load();
    } catch (cause) {
      setError(serverMessage(cause, explainError(cause, "No se pudo cambiar el pedido.")));
    } finally {
      setBusy("");
    }
  }

  async function advance(order: Order) {
    if (
      order.stage === "dispatched" &&
      !(await dialog.confirm({
        tone: "warning",
        icon: "truck",
        title: `¿Se entregó el pedido #${order.display_id}?`,
        message: "Al confirmarlo sale de esta lista.",
        confirmLabel: "Sí, entregado",
      }))
    )
      return;
    await act(
      order,
      "advance",
      { from: order.stage === "partial" ? "pending" : order.stage },
      `Pedido #${order.display_id} actualizado.`,
    );
  }

  return (
    <OperationList
      title="Pedidos por terminar"
      subtitle="Los que tu tienda tenía antes de suspenderse."
      loading={loading}
      error={asking ? "" : error}
      isEmpty={!data?.orders.length}
      empty="No queda ningún pedido por terminar."
      onRefresh={() => void load()}
    >
      {data ? (
        <Text style={styles.lead}>
          {data.store.name} está suspendida
          {data.store.reason ? `: ${data.store.reason.trim().replace(/\.$/, "")}` : ""}. No vende
          nada nuevo, pero puedes terminar estos pedidos. Para reactivarla, escribe a AgeStyles.
        </Text>
      ) : null}
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {data?.orders.map((order) => (
        <View key={order.id} style={styles.card}>
          <View style={styles.top}>
            <Text style={styles.title}>
              #{order.display_id} · {order.buyer}
            </Text>
            <StatusBadge label={STAGE[order.stage].label} tone="warning" />
          </View>
          <Text style={styles.muted}>
            {shortDate(order.created_at)} · {money(order.total, order.currency_code)} ·{" "}
            {order.payment === "paid" ? "cobrado" : "por cobrar"}
          </Text>
          {order.items.map((item) => (
            <Text key={item.id} style={styles.text}>
              {item.quantity} × {item.title}
              {item.variant ? ` · ${item.variant}` : ""}
            </Text>
          ))}
          {order.address ? <Text style={styles.muted}>{order.address}</Text> : null}
          <View style={styles.actions}>
            <Button
              title={STAGE[order.stage].next}
              loading={busy === order.id && !asking}
              disabled={Boolean(busy)}
              onPress={() => void advance(order)}
            />
            {order.payment === "paid" ? null : (
              <Button
                title="Registrar cobro"
                variant="secondary"
                disabled={Boolean(busy)}
                onPress={() => {
                  setError("");
                  setMethod(null);
                  setAsking({ order, what: "collect" });
                }}
              />
            )}
            {order.phone ? (
              <Button
                title="Llamar"
                icon="phone"
                variant="secondary"
                accessibilityLabel={`Llamar a ${order.buyer}`}
                onPress={() => void Linking.openURL(`tel:${order.phone}`)}
              />
            ) : null}
            {data.can_cancel ? (
              <Button
                title="Cancelar pedido"
                variant="danger"
                disabled={Boolean(busy)}
                onPress={() => {
                  setError("");
                  setReason("");
                  setAsking({ order, what: "cancel" });
                }}
              />
            ) : null}
          </View>
        </View>
      ))}
      {asking ? (
        <ManagementPanel
          wide={isWideWeb}
          title={
            asking.what === "cancel"
              ? `Cancelar el pedido #${asking.order.display_id}`
              : `Cobro del pedido #${asking.order.display_id}`
          }
          onClose={() => setAsking(null)}
        >
          <View style={styles.sheet}>
            {asking.what === "cancel" ? (
              <>
                <Text style={styles.text}>
                  No se puede deshacer. El comprador recibirá un aviso con el motivo.
                </Text>
                <TextInput
                  value={reason}
                  onChangeText={setReason}
                  maxLength={200}
                  multiline
                  placeholder="Motivo"
                  placeholderTextColor={theme.muted}
                  accessibilityLabel="Motivo de la cancelación"
                  style={styles.input}
                />
              </>
            ) : (
              <PillGroup
                accessibilityLabel="Cómo te pagaron"
                wrap
                value={method}
                onChange={setMethod}
                options={METHODS}
              />
            )}
            {error ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
            ) : null}
            <Button
              title={asking.what === "cancel" ? "Cancelar pedido" : "Registrar cobro"}
              variant={asking.what === "cancel" ? "danger" : "primary"}
              loading={Boolean(busy)}
              disabled={
                Boolean(busy) || (asking.what === "cancel" ? reason.trim().length < 3 : !method)
              }
              onPress={() =>
                void act(
                  asking.order,
                  asking.what,
                  asking.what === "cancel" ? { reason: reason.trim() } : { method },
                  asking.what === "cancel" ? "Pedido cancelado." : "Cobro registrado.",
                )
              }
            />
          </View>
        </ManagementPanel>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    lead: { color: theme.text, fontSize: 15, lineHeight: 21, marginBottom: 12 },
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    card: {
      gap: 8,
      padding: 14,
      marginBottom: 12,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
    },
    top: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
    title: { color: theme.text, fontSize: 16, fontWeight: "700", flexShrink: 1 },
    text: { color: theme.text, fontSize: 15, lineHeight: 21 },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    error: { color: theme.error, fontSize: 14, lineHeight: 20 },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
    sheet: { padding: 16, gap: 12 },
    input: { ...theme.field, minHeight: 80, textAlignVertical: "top" },
  });

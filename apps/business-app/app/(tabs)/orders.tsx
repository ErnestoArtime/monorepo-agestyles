import { ManualOrders } from "../../components/manual-orders";
import { apiMessage, explainError } from "@agestyles/api-client/error-cause";
import { money } from "../../lib/admin";
import { OperationSummary } from "../../components/operation-summary";
import { ManagementPager, ManagementPanel } from "../../components/management-list";
import { useNotice } from "../../hooks/use-notice";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OrderDirectory } from "../../components/order-directory";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useOptionalNotifications } from "@agestyles/features-notifications";
import { Icon } from "@agestyles/icons";
import { hasPermission, OperationList, Row, Section } from "../../components/operation-list";
import { useBusiness } from "../../context/business-context";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { OrderDetails } from "../../components/order-details";
import { useResponsive } from "../../hooks/use-responsive";
import {
  canCancelOrder,
  deliveryLines,
  isPickup,
  needsCollection,
  orderDeliveryStatus,
  orderTitle,
  ORDER_DETAIL_FIELDS,
  ORDER_PROGRESS_FIELDS,
  type BusinessOrder as Order,
  type PaymentProof,
  type DeliveryStage as Stage,
} from "../../lib/order-details";
import {
  BottomSheet,
  Button,
  ConfirmDialog,
  PillGroup,
  useDialog,
  useToast,
} from "@agestyles/ui-native";
import { variantLabel } from "../../lib/variants";

const PAGE_SIZE = 20;

type StockLocation = { id: string; name: string };

const STAGE_FILTERS: { value: Stage | "all"; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "pending", label: "Pendientes" },
  { value: "preparing", label: "En preparación" },
  { value: "ready", label: "Listos" },
  { value: "dispatched", label: "Despachados" },
  { value: "partial", label: "Entrega parcial" },
  { value: "delivered", label: "Entregados" },
];

export default function OrdersScreen() {
  const router = useRouter();
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { isWideWeb } = useResponsive();
  const { request, seller, member, offline } = useBusiness();
  const unread = useOptionalNotifications()?.unreadCount;
  const [items, setItems] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [offset, setOffset] = useState(0);
  const [count, setCount] = useState(0);
  const [detailStale, setDetailStale] = useState(false);
  const storeScope = useRef(seller?.id);
  const loadVersion = useRef(0);
  const sellerId = seller?.id;
  const [detailLoading, setDetailLoading] = useState(false);
  const [fulfilling, setFulfilling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const toast = useToast();
  const dialog = useDialog();
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [locations, setLocations] = useState<StockLocation[]>([]);
  const [locationId, setLocationId] = useState("");
  const canFulfill = hasPermission(member, "orders", "edit");
  const canOperate = canFulfill && !detailStale && selectedOrder?.status !== "canceled";
  const canCancel =
    canOperate &&
    hasPermission(member, "orders", "manage") &&
    selectedOrder &&
    canCancelOrder(selectedOrder);
  const [collecting, setCollecting] = useState(false);
  const [savingCollection, setSavingCollection] = useState(false);
  const [method, setMethod] = useState<"cash" | "transfer" | "other">("cash");
  const [stageFilter, setStageFilter] = useState<Stage | "all">("all");

  /** Adds how each payment is going; without it the order still shows Medusa's status. */
  const withProofs = useCallback(
    async (orders: Order[]): Promise<Order[]> => {
      if (!orders.length) return orders;
      const payments = await request<{
        order_payments: {
          order_id: string;
          status: PaymentProof;
          collected?: Order["collected"];
        }[];
      }>(`/vendor/agestyles/order-payments?order_id=${orders.map(({ id }) => id).join(",")}`).catch(
        () => null,
      );
      if (!payments) return orders.map((order) => ({ ...order, proofUnavailable: true }));
      const proofs = new Map(payments.order_payments.map((entry) => [entry.order_id, entry]));
      return orders.map((order) => {
        const payment = proofs.get(order.id);
        return { ...order, proof: payment?.status, collected: payment?.collected };
      });
    },
    [request],
  );

  const load = useCallback(async () => {
    if (!sellerId) return;
    const version = ++loadVersion.current;
    setLoading(true);
    setError("");
    try {
      const data = await request<{ orders?: Order[]; count?: number }>(
        `/vendor/orders?limit=${PAGE_SIZE}&offset=${offset}&order=-created_at&fields=${ORDER_PROGRESS_FIELDS}`,
      );
      if (version !== loadVersion.current || storeScope.current !== sellerId) return;
      const orders = await withProofs(data?.orders ?? []);
      if (version !== loadVersion.current || storeScope.current !== sellerId) return;
      setItems(orders);
      setCount(data?.count ?? data?.orders?.length ?? 0);
    } catch (cause) {
      if (version === loadVersion.current)
        setError(
          (cause as { status?: number }).status === 403
            ? "Tu rol no puede consultar los pedidos de esta tienda."
            : explainError(cause, "No se pudieron cargar los pedidos. Inténtalo de nuevo."),
        );
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, [request, sellerId, offset, withProofs]);

  useEffect(() => {
    storeScope.current = sellerId;
    setSelectedOrder(null);
    setLocations([]);
    setLocationId("");
    setItems([]);
    setCount(0);
    setOffset(0);
    setDetailLoading(false);
    setFulfilling(false);
    setConfirmCancel(false);
    setCollecting(false);
    setCanceling(false);
    setStageFilter("all");
  }, [sellerId]);

  // On coming back to the tab, with the connection back and when a notice arrives (AG-251): the
  // list stays on screen while the new one is read.
  useFocusEffect(
    useCallback(() => {
      const versionRef = loadVersion;
      void load();
      return () => {
        versionRef.current++;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load, offline, unread]),
  );

  const outstanding = useMemo(
    () =>
      selectedOrder ? deliveryLines(selectedOrder, false).filter((line) => line.remaining > 0) : [],
    [selectedOrder],
  );

  async function fetchDetail(id: string) {
    const detail = await request<{ order?: Order }>(
      `/vendor/orders/${id}?fields=${ORDER_DETAIL_FIELDS}`,
    );
    if (!detail.order) throw new Error("Pedido no disponible");
    return (await withProofs([detail.order]))[0];
  }

  async function openOrder(order: Order) {
    setDetailLoading(true);
    setError("");
    setNotice("");
    try {
      const [detail, locationData] = await Promise.all([
        fetchDetail(order.id),
        canFulfill
          ? request<{ stock_locations?: StockLocation[] }>(
              "/vendor/stock-locations?limit=50&fields=id,name",
            )
          : null,
      ]);
      if (storeScope.current !== sellerId) return;
      setDetailStale(false);
      const choices = locationData?.stock_locations ?? [];
      setLocations(choices);
      setLocationId(choices.length === 1 ? choices[0].id : "");
      setSelectedOrder(detail);
    } catch (cause) {
      if (storeScope.current === sellerId)
        setError(explainError(cause, "No se pudo abrir el pedido."));
    } finally {
      if (storeScope.current === sellerId) setDetailLoading(false);
    }
  }

  // From a notification: straight to its order (AG-203).
  const { pedido } = useLocalSearchParams<{ pedido?: string }>();
  const openLinked = useRef(openOrder);
  openLinked.current = openOrder;
  useEffect(() => {
    if (!pedido || !sellerId) return;
    void openLinked.current({ id: pedido } as Order);
    router.setParams({ pedido: undefined } as never);
  }, [pedido, router, sellerId]);

  async function refreshAfterChange(order: Order) {
    try {
      const detail = await fetchDetail(order.id);
      if (storeScope.current !== sellerId) return;
      setDetailStale(false);
      setError("");
      setSelectedOrder((current) => (current?.id === detail.id ? detail : current));
      setItems((current) => current.map((entry) => (entry.id === detail.id ? detail : entry)));
    } catch {
      if (storeScope.current !== sellerId) return;
      setDetailStale(true);
      setError("No se pudo actualizar el detalle. Inténtalo de nuevo.");
    }
  }

  async function cancelOrder() {
    if (!selectedOrder || !canCancel || canceling || fulfilling || storeScope.current !== sellerId)
      return;
    setConfirmCancel(false);
    setCanceling(true);
    setNotice("");
    setError("");
    try {
      await request(`/vendor/agestyles/orders/${selectedOrder.id}/cancel`, "POST", {});
      if (storeScope.current !== sellerId) return;
      const canceled = { ...selectedOrder, status: "canceled" };
      setSelectedOrder((current) => (current?.id === canceled.id ? canceled : current));
      setItems((current) => current.map((item) => (item.id === canceled.id ? canceled : item)));
      setNotice("Pedido cancelado. Se han liberado las reservas del pedido.");
    } catch (cause) {
      if (storeScope.current !== sellerId) return;
      const message =
        (cause as { status?: number }).status === 400
          ? "No se pudo cancelar. Actualiza el pedido y revisa el pago y la preparación."
          : explainError(cause, "No se pudo confirmar la cancelación. Actualiza el pedido.");
      setDetailStale(true);
      setError(message);
      toast.show(message, "error");
    } finally {
      if (storeScope.current === sellerId) setCanceling(false);
    }
  }

  async function confirmPreparation() {
    // A single touch takes the stock out (AG-203).
    const accepted = await dialog.confirm({
      tone: "info",
      icon: "package",
      title: "¿Empezar a preparar el pedido?",
      message:
        "Se descontarán las existencias y el comprador verá que lo estás preparando. Podrás cancelarlo hasta que lo despaches.",
      confirmLabel: "Iniciar preparación",
    });
    if (accepted) await prepareOrder();
  }

  async function prepareOrder() {
    if (
      !canOperate ||
      !selectedOrder ||
      !locationId ||
      !outstanding.length ||
      fulfilling ||
      canceling
    )
      return;
    setFulfilling(true);
    setError("");
    setNotice("");
    try {
      await request(`/vendor/agestyles/orders/${selectedOrder.id}/fulfillments`, "POST", {
        action: "start",
        location_id: locationId,
        items: outstanding.map((item) => ({ id: item.id, quantity: item.remaining })),
      });
      if (storeScope.current !== sellerId) return;
      setNotice(
        `Pedido ${selectedOrder.display_id ?? selectedOrder.id.slice(-6)}: preparación iniciada.`,
      );
      await refreshAfterChange(selectedOrder);
    } catch (cause) {
      if (storeScope.current === sellerId)
        setError(explainError(cause, "No se pudo preparar el pedido."));
    } finally {
      if (storeScope.current === sellerId) setFulfilling(false);
    }
  }

  const pickup = isPickup(selectedOrder);
  const activeFulfillment = [...(selectedOrder?.fulfillments ?? [])]
    .reverse()
    .find((fulfillment) => !fulfillment.canceled_at && !fulfillment.delivered_at);
  const nextAction = activeFulfillment
    ? activeFulfillment.shipped_at
      ? "deliver"
      : activeFulfillment.packed_at
        ? "dispatch"
        : "ready"
    : null;

  async function advanceOrder(action: "ready" | "dispatch" | "deliver") {
    if (!canOperate || !selectedOrder || !activeFulfillment || fulfilling) return;
    setFulfilling(true);
    setError("");
    setNotice("");
    try {
      await request(`/vendor/agestyles/orders/${selectedOrder.id}/fulfillments`, "POST", {
        action,
        fulfillment_id: activeFulfillment.id,
      });
      if (storeScope.current !== sellerId) return;
      const labels = {
        ready: "Preparación del envío completada.",
        dispatch: pickup
          ? "El comprador ya ve que puede recogerlo."
          : "Despacho del envío registrado.",
        deliver: "Entrega del envío registrada.",
      };
      setNotice(labels[action]);
      await refreshAfterChange(selectedOrder);
    } catch (cause) {
      if (storeScope.current === sellerId)
        setError(explainError(cause, "No se pudo actualizar la etapa del pedido."));
    } finally {
      if (storeScope.current === sellerId) setFulfilling(false);
    }
  }

  /** The one thing to do now with this order, kept at the bottom of its page. */
  const step =
    !canOperate || !selectedOrder
      ? null
      : activeFulfillment && nextAction
        ? {
            title:
              nextAction === "ready"
                ? "Marcar como listo"
                : nextAction === "dispatch"
                  ? pickup
                    ? "Avisar que está listo"
                    : "Marcar despachado"
                  : "Confirmar entrega",
            disabled: false,
            onPress: () => void advanceOrder(nextAction),
          }
        : outstanding.length
          ? {
              title: "Iniciar preparación",
              disabled: !locationId,
              onPress: () => void confirmPreparation(),
            }
          : null;
  const collectable = Boolean(canOperate && selectedOrder && needsCollection(selectedOrder));

  async function collect() {
    if (!selectedOrder || savingCollection) return;
    setSavingCollection(true);
    setError("");
    setNotice("");
    try {
      await request(`/vendor/agestyles/orders/${selectedOrder.id}/collect`, "POST", { method });
      if (storeScope.current !== sellerId) return;
      setCollecting(false);
      setNotice("Cobro registrado. Hemos avisado al comprador.");
      await refreshAfterChange(selectedOrder);
    } catch (cause) {
      if (storeScope.current !== sellerId) return;
      setCollecting(false);
      setError(
        apiMessage(cause) ??
          explainError(cause, "No se pudo registrar el cobro. Actualiza el pedido y repítelo."),
      );
    } finally {
      setSavingCollection(false);
    }
  }

  const visible = items.filter(
    (order) => stageFilter === "all" || orderDeliveryStatus(order).stage === stageFilter,
  );

  return (
    <OperationList
      title="Pedidos"
      subtitle="Consulta los pedidos de la tienda y prepara los artículos pendientes de envío."
      loading={loading}
      error={selectedOrder ? "" : error}
      scope={!items.length && seller ? "Tienda · " + seller.name : undefined}
      empty="Aún no hay pedidos en línea."
      isEmpty={!items.length}
      onRefresh={() => void load()}
    >
      {sellerId && <ManualOrders key={sellerId} onRetry={load} refreshing={loading} />}
      {notice && !selectedOrder ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {items.length ? (
        <OperationSummary
          store={seller?.name}
          scope={
            count > PAGE_SIZE
              ? `Página ${Math.floor(offset / PAGE_SIZE) + 1} · ${count} pedidos`
              : "Etapa de entrega"
          }
          states={items.map((order) => orderDeliveryStatus(order).stage)}
          options={[...STAGE_FILTERS, { value: "other", label: "Otros" }]}
          value={stageFilter}
          onChange={setStageFilter}
        />
      ) : null}
      {items.length ? (
        <Section first plain title={`Pedidos · ${visible.length}`}>
          <OrderDirectory
            caption="Pedidos de la tienda"
            orders={visible}
            onOpen={(order) => {
              if (!detailLoading) void openOrder(order);
            }}
          />
          {!visible.length ? (
            <View style={styles.filters}>
              <Text style={styles.muted}>
                No hay pedidos de esta página en la etapa seleccionada.
              </Text>
              <Button
                title="Ver todas las etapas"
                variant="secondary"
                onPress={() => setStageFilter("all")}
              />
            </View>
          ) : null}
          <ManagementPager
            count={count}
            offset={offset}
            limit={PAGE_SIZE}
            loading={loading}
            onChange={setOffset}
          />
        </Section>
      ) : null}
      {detailLoading ? <Text style={styles.muted}>Cargando el detalle del pedido…</Text> : null}
      {selectedOrder ? (
        <ManagementPanel
          wide={isWideWeb}
          fullScreen
          title={orderTitle(selectedOrder)}
          footer={
            step || collectable ? (
              <View style={styles.footer}>
                {collectable ? (
                  <Button
                    title="Registrar cobro"
                    variant={step ? "secondary" : "primary"}
                    disabled={fulfilling || canceling}
                    style={styles.grow}
                    onPress={() => setCollecting(true)}
                  />
                ) : null}
                {step ? (
                  <Button
                    title={step.title}
                    loading={fulfilling}
                    disabled={step.disabled || canceling || savingCollection}
                    style={styles.grow}
                    onPress={step.onPress}
                  />
                ) : null}
              </View>
            ) : undefined
          }
          onClose={() => {
            setConfirmCancel(false);
            setSelectedOrder(null);
          }}
        >
          <OrderDetails order={selectedOrder} storeName={seller?.name}>
            {selectedOrder.proofUnavailable ? (
              <Text style={styles.muted}>No se pudieron consultar los comprobantes de pago.</Text>
            ) : null}
            {detailStale || selectedOrder.proofUnavailable ? (
              <Button
                title="Actualizar detalle"
                variant="secondary"
                onPress={() => void refreshAfterChange(selectedOrder)}
              />
            ) : null}
            {notice ? (
              <Text accessibilityRole="alert" style={styles.notice}>
                {notice}
              </Text>
            ) : null}
            {error ? (
              <Text accessibilityRole="alert" style={styles.muted}>
                {error}
              </Text>
            ) : null}
            {selectedOrder.status !== "canceled" ? (
              <Section title="Artículos por preparar">
                {outstanding.length ? (
                  outstanding.map((item) => (
                    <Row
                      key={item.id}
                      title={item.title ?? "Artículo"}
                      detail={
                        variantLabel(item.variant_title)
                          ? `${variantLabel(item.variant_title)} · ${item.remaining} por preparar`
                          : `${item.remaining} por preparar`
                      }
                    />
                  ))
                ) : (
                  <Text style={styles.muted}>
                    Todos los artículos de este pedido ya tienen preparación registrada.
                  </Text>
                )}
                {canOperate &&
                outstanding.length &&
                !activeFulfillment &&
                locations.length !== 1 ? (
                  <View style={styles.fulfillmentPanel}>
                    <Text style={styles.panelTitle}>Ubicación de preparación</Text>
                    {locations.length ? (
                      locations.map((location) => (
                        <Pressable
                          key={location.id}
                          onPress={() => setLocationId(location.id)}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: locationId === location.id }}
                          accessibilityLabel={location.name}
                          style={[
                            styles.locationChoice,
                            locationId === location.id && styles.locationSelected,
                          ]}
                        >
                          <Icon
                            name={locationId === location.id ? "check" : "warehouse"}
                            size={19}
                            color={locationId === location.id ? theme.action : theme.muted}
                          />
                          <Text style={styles.locationText}>{location.name}</Text>
                        </Pressable>
                      ))
                    ) : (
                      <Text style={styles.muted}>Esta tienda no tiene almacenes habilitados.</Text>
                    )}
                  </View>
                ) : null}
                {canOperate && activeFulfillment && nextAction ? (
                  <View style={styles.fulfillmentPanel}>
                    <Text style={styles.panelTitle}>
                      Etapa actual:{" "}
                      {activeFulfillment.shipped_at
                        ? pickup
                          ? "Listo para recoger"
                          : "Despachado"
                        : activeFulfillment.packed_at
                          ? pickup
                            ? "Preparado"
                            : "Listo para envío"
                          : "En preparación"}
                    </Text>
                  </View>
                ) : null}
              </Section>
            ) : null}
            <BottomSheet
              visible={collecting}
              onClose={() => setCollecting(false)}
              title="¿Cómo te pagaron?"
              footer={
                <Button
                  title={`Registrar ${money(selectedOrder.total, selectedOrder.currency_code)}`}
                  style={styles.grow}
                  loading={savingCollection}
                  onPress={() => void collect()}
                />
              }
            >
              <View style={styles.collect}>
                <PillGroup
                  accessibilityLabel="Forma de pago"
                  value={method}
                  onChange={setMethod}
                  options={[
                    { value: "cash", label: "Efectivo" },
                    { value: "transfer", label: "Transferencia" },
                    { value: "other", label: "Otra" },
                  ]}
                />
                <Text style={styles.collectNote}>
                  Hazlo solo si ya tienes el dinero completo. Quedará escrito que lo registraste tú,
                  se avisará al comprador y el pedido ya no se podrá cancelar desde aquí.
                </Text>
              </View>
            </BottomSheet>
            {canCancel ? (
              <Section title="Cancelar pedido">
                <Text style={styles.muted}>
                  Comprueba que no hayas cobrado en efectivo ni por transferencia. La cancelación
                  libera las unidades reservadas.
                </Text>
                <View style={styles.fulfillmentPanel}>
                  <Button
                    title="Cancelar pedido"
                    variant="danger"
                    loading={canceling}
                    disabled={fulfilling}
                    onPress={() => setConfirmCancel(true)}
                  />
                </View>
                <ConfirmDialog
                  visible={confirmCancel}
                  title={`¿Cancelar el pedido #${selectedOrder.display_id ?? selectedOrder.id.slice(-6)}?`}
                  message="Se deshará la preparación, se liberarán las reservas y se avisará al comprador. Los pedidos de otras tiendas seguirán activos. Esta acción no se puede deshacer."
                  tone="danger"
                  primary={{ label: "Cancelar pedido", onPress: () => void cancelOrder() }}
                  secondary={{ label: "Conservar pedido", onPress: () => setConfirmCancel(false) }}
                  onClose={() => setConfirmCancel(false)}
                />
              </Section>
            ) : null}
          </OrderDetails>
        </ManagementPanel>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    muted: { color: theme.muted, fontSize: 14, lineHeight: 20, padding: 16 },
    fulfillmentPanel: {
      padding: 14,
      gap: 10,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    panelTitle: { color: theme.text, fontSize: 14, fontWeight: "600", marginBottom: 2 },
    locationChoice: {
      minHeight: 48,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      backgroundColor: theme.surface,
    },
    locationSelected: { borderColor: theme.action, backgroundColor: theme.selectedSurface },
    locationText: { color: theme.text, fontSize: 14, flex: 1 },
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    filters: { marginBottom: 12 },
    footer: { flexDirection: "row", gap: 10 },
    grow: { flex: 1 },
    collect: { gap: 14 },
    collectNote: { color: theme.muted, fontSize: 14, lineHeight: 20 },
  });

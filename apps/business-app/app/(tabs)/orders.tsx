import { OrderEditor } from "../../components/order-editor";
import {
  filtersQuery,
  NO_FILTERS,
  OrderFilterBar,
  type OrderCounts,
  type OrderFilters,
} from "../../components/order-filters";
import { OrderPaymentSection } from "../../components/order-proof";
import { ReasonSheet } from "../../components/reason-sheet";
import { useAdmin } from "../../context/admin-context";
import { deliverCsv } from "../../lib/inventory-movements";
import { isNetworkError } from "../../lib/network";
import { readOrdersCopy, saveOrdersCopy } from "../../lib/offline-store";
import { managesStore } from "../../lib/sections";
import {
  ManualOrders,
  NewManualOrderButton,
  useManualOrders,
} from "../../components/manual-orders";
import { COMMISSIONS, type AgentSale } from "../../lib/commissions";
import { apiMessage, explainError } from "@agestyles/api-client/error-cause";
import { money, shortDate } from "../../lib/admin";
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
  agreedCup,
  amountDue,
  cancelObstacle,
  canCancelOrder,
  currentStage,
  deliveryLines,
  isPickup,
  needsCollection,
  orderDeliveryStatus,
  orderTitle,
  ORDER_DETAIL_FIELDS,
  type BusinessOrder as Order,
  type PaymentProof,
} from "../../lib/order-details";
import { BottomSheet, Button, PillGroup, useDialog } from "@agestyles/ui-native";
import { variantLabel } from "../../lib/variants";

const PAGE_SIZE = 20;

type StockLocation = { id: string; name: string };

const OPEN_STAGES = ["pending", "preparing", "ready", "dispatched", "partial"];
/** The open orders are kept on the phone again after this long, or when their number changes. */
const COPY_EVERY = 5 * 60 * 1000;
const REASONS = {
  cancel: ["No queda esa pieza", "El cliente ya no lo quiere", "No puedo entregarlo"],
  reject: ["No ha llegado a la cuenta", "El importe no coincide", "La referencia no existe"],
  void: ["Lo registré por error", "He devuelto el dinero", "El pago no llegó"],
};
const PREVIOUS: Record<string, string> = {
  preparing: "sin preparar",
  ready: "en preparación",
  dispatched: "preparado, sin salir",
  delivered: "de camino, sin entregar",
};
type Filter = { filtro?: string; pedido?: string };

export default function OrdersScreen() {
  const router = useRouter();
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { isWideWeb } = useResponsive();
  const { request, requestText, seller, member, offline } = useBusiness();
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
  const { admin } = useAdmin();
  /** What is being undone, which asks for a reason. */
  const [asking, setAsking] = useState<keyof typeof REASONS | null>(null);
  const [reasonError, setReasonError] = useState("");
  const [canceling, setCanceling] = useState(false);
  const dialog = useDialog();
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [locations, setLocations] = useState<StockLocation[]>([]);
  const [locationId, setLocationId] = useState("");
  const canFulfill = hasPermission(member, "orders", "edit");
  const canOperate = canFulfill && !detailStale && selectedOrder?.status !== "canceled";
  const mayCancel = canOperate && hasPermission(member, "orders", "manage");
  const canCancel = mayCancel && selectedOrder && canCancelOrder(selectedOrder);
  const obstacle = mayCancel && selectedOrder ? cancelObstacle(selectedOrder) : null;
  const [collecting, setCollecting] = useState(false);
  const [savingCollection, setSavingCollection] = useState(false);
  const [method, setMethod] = useState<"cash" | "transfer" | "other">("cash");
  const [filters, setFilters] = useState<OrderFilters>(NO_FILTERS);
  const [text, setText] = useState("");
  const [counts, setCounts] = useState<OrderCounts>({ stages: {}, payments: {} });
  const [exporting, setExporting] = useState(false);
  /** When the orders on screen were kept on this phone; null while they are the server's. */
  const [copyDate, setCopyDate] = useState<string | null>(null);
  const memberId = member?.member?.id;
  const lastCopy = useRef({ at: 0, open: "" });
  const filtering = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);

  const manual = useManualOrders({
    query: useMemo(() => filtersQuery(filters), [filters]),
    refreshing: loading,
  });

  const changeFilters = useCallback((change: Partial<OrderFilters>) => {
    setFilters((current) => ({ ...current, ...change }));
    setOffset(0);
  }, []);
  // The server looks for it once the person stops writing.
  useEffect(() => {
    if (text.trim() === filters.q) return;
    const timer = setTimeout(() => changeFilters({ q: text.trim() }), 350);
    return () => clearTimeout(timer);
  }, [changeFilters, filters.q, text]);

  /** Adds how each payment is going; without it the order still shows Medusa's status. */
  const withProofs = useCallback(
    async (orders: Order[]): Promise<Order[]> => {
      if (!orders.length) return orders;
      const payments = await request<{
        order_payments: {
          order_id: string;
          status: PaymentProof;
          collected?: Order["collected"];
          payment?: Order["payment"];
          rejected?: Order["rejected"];
          voided?: Order["voided"];
        }[];
      }>(`/vendor/agestyles/order-payments?order_id=${orders.map(({ id }) => id).join(",")}`).catch(
        () => null,
      );
      if (!payments) return orders.map((order) => ({ ...order, proofUnavailable: true }));
      const proofs = new Map(payments.order_payments.map((entry) => [entry.order_id, entry]));
      return orders.map((order) => {
        const { status, collected, payment, rejected, voided } = proofs.get(order.id) ?? {};
        // A voided payment leaves the order as if nobody had paid.
        const proof = voided ? undefined : status;
        return { ...order, proof, collected, payment, rejected, voided };
      });
    },
    [request],
  );

  /** Keeps the orders still to be delivered, with their address and phone (AG-251). */
  const keepOpenOrders = useCallback(
    async (stages: Record<string, number>) => {
      if (!sellerId || !memberId) return;
      const open = OPEN_STAGES.map((stage) => stages[stage] ?? 0).join();
      if (lastCopy.current.open === open && Date.now() - lastCopy.current.at < COPY_EVERY) return;
      lastCopy.current = { at: Date.now(), open };
      const owner = { seller_id: sellerId, member_id: memberId };
      await saveOrdersCopy(owner, async () => {
        const pages = await Promise.all(
          ["to_prepare", "to_deliver"].map((stage) =>
            request<{ orders: Order[] }>(`/vendor/agestyles/orders?stage=${stage}`),
          ),
        );
        const ids = pages.flatMap(({ orders }) => orders.map(({ id }) => `id[]=${id}`));
        if (!ids.length) return [];
        const { orders } = await request<{ orders?: Order[] }>(
          `/vendor/orders?${ids.join("&")}&limit=${ids.length}&order=-created_at&fields=${ORDER_DETAIL_FIELDS}`,
        );
        return withProofs(orders ?? []);
      });
    },
    [memberId, request, sellerId, withProofs],
  );

  const load = useCallback(async () => {
    if (!sellerId) return;
    const version = ++loadVersion.current;
    const stale = () => version !== loadVersion.current || storeScope.current !== sellerId;
    setLoading(true);
    setError("");
    try {
      const data = await request<{ orders: Order[]; count: number } & OrderCounts>(
        `/vendor/agestyles/orders?offset=${offset}&${filtersQuery(filters)}`,
      );
      if (stale()) return;
      setItems(data.orders);
      setCount(data.count);
      setCounts({ stages: data.stages, payments: data.payments });
      setCopyDate(null);
      if (!filtering) void keepOpenOrders(data.stages).catch(() => (lastCopy.current.at = 0));
    } catch (cause) {
      const copy =
        memberId && isNetworkError(cause)
          ? await readOrdersCopy({ seller_id: sellerId, member_id: memberId })
          : null;
      if (stale()) return;
      if (copy) {
        setItems(copy.orders);
        setCount(copy.orders.length);
        setCopyDate(copy.saved_at);
        return;
      }
      setError(
        (cause as { status?: number }).status === 403
          ? "Tu rol no puede consultar los pedidos de esta tienda."
          : explainError(cause, "No se pudieron cargar los pedidos. Inténtalo de nuevo."),
      );
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, [request, sellerId, memberId, offset, filters, filtering, keepOpenOrders]);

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
    setAsking(null);
    setCollecting(false);
    setCanceling(false);
    setFilters(NO_FILTERS);
    setText("");
    setCounts({ stages: {}, payments: {} });
    setCopyDate(null);
    lastCopy.current = { at: 0, open: "" };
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
    const [[order], agent] = await Promise.all([withProofs([detail.order]), fetchAgent(id)]);
    return { ...order, agent };
  }

  /** The server answers only to who may see the sale; for the rest nothing is said (AG-304). */
  async function fetchAgent(id: string): Promise<Order["agent"]> {
    const sales = await request<{ agent_sales: (AgentSale & { agent_name?: string })[] }>(
      `${COMMISSIONS.sales}?order_id=${encodeURIComponent(id)}&limit=1`,
    ).catch(() => null);
    // An API that does not know this filter answers with any sale.
    const sale = sales?.agent_sales.find(({ order_id }) => order_id === id);
    return sale?.agent_name
      ? {
          name: sale.agent_name,
          status: sale.status,
          commission: sale.lines.reduce((sum, line) => sum + Number(line.commission ?? 0), 0),
        }
      : undefined;
  }

  async function openOrder(order: Order) {
    if (copyDate) {
      // Only to read it: nothing can be changed without connection.
      setDetailStale(true);
      setError("");
      setNotice("");
      setSelectedOrder(items.find(({ id }) => id === order.id) ?? null);
      return;
    }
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
  const { pedido, filtro } = useLocalSearchParams<Filter>();
  // From the summary: only the orders it counted (AG-251).
  useEffect(() => {
    if (!filtro || !sellerId) return;
    setText("");
    setOffset(0);
    setFilters({
      ...NO_FILTERS,
      ...(filtro === "to_collect" ? { payment: filtro } : {}),
      ...(filtro === "to_prepare" || filtro === "to_deliver" ? { stage: filtro } : {}),
    });
    router.setParams({ filtro: undefined } as never);
  }, [filtro, router, sellerId]);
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
      // The counts and the filter may no longer be right.
      void load();
    } catch {
      if (storeScope.current !== sellerId) return;
      setDetailStale(true);
      setError("No se pudo actualizar el detalle. Inténtalo de nuevo.");
    }
  }

  /** Cancels the order, rejects its proof or voids its payment, with the reason written. */
  async function undo(reason: string) {
    if (!selectedOrder || !asking || canceling || fulfilling) return;
    const order = selectedOrder;
    const [path, body, done] = {
      cancel: [
        `/vendor/agestyles/orders/${order.id}/cancel`,
        reason ? { reason } : {},
        "Pedido cancelado. Se han liberado las reservas del pedido.",
      ] as const,
      reject: [
        `/vendor/agestyles/order-payments/${order.payment?.id}/reject`,
        { reason },
        "Comprobante rechazado. Hemos avisado al comprador.",
      ] as const,
      void: [
        `/vendor/agestyles/orders/${order.id}/void-payment`,
        { reason, payment_id: order.payment?.id },
        currentStage(order)?.from === "dispatched"
          ? "Cobro anulado. El pedido vuelve a estar por cobrar. Para cancelarlo, vuelve antes a la etapa anterior."
          : "Cobro anulado. El pedido vuelve a estar por cobrar.",
      ] as const,
    }[asking];
    setCanceling(true);
    setReasonError("");
    setNotice("");
    setError("");
    try {
      await request(path, "POST", body);
      if (storeScope.current !== sellerId) return;
      setAsking(null);
      setNotice(done);
      await refreshAfterChange(order);
    } catch (cause) {
      if (storeScope.current !== sellerId) return;
      setReasonError(
        apiMessage(cause) ??
          explainError(cause, "No se pudo confirmar el cambio. Actualiza el pedido y repítelo."),
      );
    } finally {
      if (storeScope.current === sellerId) setCanceling(false);
    }
  }

  async function exportCsv() {
    setExporting(true);
    setError("");
    try {
      const csv = await requestText(`/vendor/agestyles/orders/export?${filtersQuery(filters)}`);
      await deliverCsv(csv, `pedidos-${new Date().toISOString().slice(0, 10)}.csv`);
    } catch (cause) {
      setError(apiMessage(cause) ?? explainError(cause, "No se pudieron exportar los pedidos."));
    } finally {
      setExporting(false);
    }
  }

  async function confirmPreparation() {
    // A single touch takes the stock out (AG-203).
    const accepted = await dialog.confirm({
      tone: "info",
      icon: "package",
      title: "¿Empezar a preparar el pedido?",
      message:
        "Se descontarán las existencias y el comprador verá que lo estás preparando. Podrás volver atrás hasta que lo entregues.",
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
  const stage = currentStage(selectedOrder);
  // Once delivered, only the administration of the marketplace corrects it.
  const canStepBack = Boolean(canOperate && stage && (stage.from !== "delivered" || admin));

  async function confirmStepBack() {
    if (!selectedOrder || !stage || fulfilling) return;
    const accepted = await dialog.confirm({
      tone: "warning",
      title: "¿Volver a la etapa anterior?",
      message: `El pedido quedará ${PREVIOUS[stage.from]}${
        stage.from === "preparing" ? " y sus unidades volverán a estar reservadas" : ""
      }. Avisaremos al comprador de la corrección.`,
      confirmLabel: "Volver atrás",
    });
    if (!accepted) return;
    setFulfilling(true);
    setError("");
    setNotice("");
    try {
      await request(`/vendor/agestyles/orders/${selectedOrder.id}/fulfillments`, "POST", {
        action: "back",
        fulfillment_id: stage.id,
        from: stage.from,
      });
      if (storeScope.current !== sellerId) return;
      setNotice("Etapa corregida. Hemos avisado al comprador.");
      await refreshAfterChange(selectedOrder);
    } catch (cause) {
      if (storeScope.current === sellerId)
        setError(
          apiMessage(cause) ?? explainError(cause, "No se pudo volver a la etapa anterior."),
        );
    } finally {
      if (storeScope.current === sellerId) setFulfilling(false);
    }
  }

  async function confirmDelivery() {
    if (!selectedOrder) return;
    const unpaid = needsCollection(selectedOrder);
    const accepted = await dialog.confirm({
      tone: "info",
      icon: "truck",
      title: pickup ? "¿Ya lo recogió el cliente?" : "¿Confirmar la entrega?",
      message:
        "Se avisará al comprador y ya no podrás volver atrás: después de entregar solo lo corrige la administración de AgeStyles.",
      confirmLabel: "Confirmar entrega",
    });
    if (!accepted || !(await advanceOrder("deliver")) || !unpaid) return;
    const due = amountDue(selectedOrder);
    const collected = await dialog.confirm({
      tone: "info",
      icon: "wallet",
      title: "¿Ya cobraste?",
      message: `Este pedido se ha entregado sin registrar el cobro de ${money(due.amount, due.currency)}.`,
      confirmLabel: "Registrar el cobro",
      cancelLabel: "Todavía no",
    });
    if (collected) setCollecting(true);
  }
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
    if (!canOperate || !selectedOrder || !activeFulfillment || fulfilling) return false;
    setFulfilling(true);
    setError("");
    setNotice("");
    try {
      await request(`/vendor/agestyles/orders/${selectedOrder.id}/fulfillments`, "POST", {
        action,
        fulfillment_id: activeFulfillment.id,
      });
      if (storeScope.current !== sellerId) return false;
      const labels = {
        ready: "Preparación del envío completada.",
        dispatch: pickup
          ? "El comprador ya ve que puede recogerlo."
          : "Despacho del envío registrado.",
        deliver: "Entrega del envío registrada.",
      };
      setNotice(labels[action]);
      await refreshAfterChange(selectedOrder);
      return true;
    } catch (cause) {
      if (storeScope.current === sellerId)
        setError(explainError(cause, "No se pudo actualizar la etapa del pedido."));
      return false;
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
            onPress: () =>
              void (nextAction === "deliver" ? confirmDelivery() : advanceOrder(nextAction)),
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

  const proofWaiting = selectedOrder?.proof === "pending";
  const cup = selectedOrder ? agreedCup(selectedOrder) : null;
  const due = selectedOrder ? amountDue(selectedOrder) : null;
  const paid = selectedOrder?.proof === "verified";
  const canVoid = Boolean(canOperate && paid && (managesStore(member) || admin));

  // With only manual ones they can be searched too.
  const searching = items.length > 0 || filtering || !!manual.page?.count;
  const addManual = manual.canAdd ? <NewManualOrderButton /> : null;

  return (
    <OperationList
      title="Pedidos"
      subtitle="Busca un pedido, prepáralo, entrégalo y registra su cobro."
      loading={loading}
      error={selectedOrder ? "" : error}
      scope={!items.length && !filtering && seller ? "Tienda · " + seller.name : undefined}
      empty="Aún no hay pedidos en línea."
      isEmpty={!items.length && !filtering}
      onRefresh={() => void load()}
    >
      {notice && !selectedOrder ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {copyDate ? (
        <Text accessibilityRole="alert" style={styles.muted}>
          Sin conexión. Son los pedidos por entregar guardados en este teléfono el{" "}
          {shortDate(copyDate)} a las{" "}
          {new Date(copyDate).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}.
          Puedes consultarlos, pero no cambiarlos.
        </Text>
      ) : searching ? (
        <OrderFilterBar
          action={addManual}
          store={seller?.name}
          text={text}
          onText={setText}
          filters={filters}
          counts={counts}
          onChange={changeFilters}
          onExport={count && (managesStore(member) || admin) ? () => void exportCsv() : undefined}
          exporting={exporting}
        />
      ) : null}
      {(copyDate || !searching) && addManual ? (
        <View style={styles.filters}>{addManual}</View>
      ) : null}
      <ManualOrders
        orders={manual}
        opened={!!filters.q || !items.length}
        onRetry={() => void load()}
      />
      {items.length || filtering ? (
        <Section first plain title={`Pedidos · ${count}`}>
          <OrderDirectory
            caption="Pedidos de la tienda"
            orders={items}
            onOpen={(order) => {
              if (!detailLoading) void openOrder(order);
            }}
          />
          {!items.length && !loading ? (
            <View style={styles.filters}>
              <Text style={styles.muted}>
                {manual.page?.count
                  ? "Ningún pedido en línea coincide con lo que buscas."
                  : "Ningún pedido coincide con lo que buscas."}
              </Text>
              <Button
                title="Ver todos los pedidos"
                variant="secondary"
                onPress={() => {
                  setText("");
                  changeFilters(NO_FILTERS);
                }}
              />
            </View>
          ) : null}
          {copyDate ? null : (
            <ManagementPager
              count={count}
              offset={offset}
              limit={PAGE_SIZE}
              loading={loading}
              onChange={setOffset}
            />
          )}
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
                    title={proofWaiting ? "Confirmar pago" : "Registrar cobro"}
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
            setAsking(null);
            setSelectedOrder(null);
          }}
        >
          <OrderDetails order={selectedOrder} storeName={seller?.name}>
            {selectedOrder.proofUnavailable ? (
              <Text style={styles.muted}>No se pudieron consultar los comprobantes de pago.</Text>
            ) : null}
            <OrderPaymentSection
              key={selectedOrder.id}
              order={selectedOrder}
              onReject={canOperate && proofWaiting ? () => setAsking("reject") : undefined}
              onVoid={canVoid ? () => setAsking("void") : undefined}
            />
            {!copyDate && (detailStale || selectedOrder.proofUnavailable) ? (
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
            {selectedOrder.status !== "canceled" &&
            (orderDeliveryStatus(selectedOrder).stage !== "delivered" || canStepBack) ? (
              <Section
                title={outstanding.length ? "Artículos por preparar" : "Etapa de la entrega"}
              >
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
                    {orderDeliveryStatus(selectedOrder).stage === "delivered"
                      ? "Todos los artículos se han entregado."
                      : "Todos los artículos de este pedido ya están preparados o en camino."}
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
                {canStepBack ? (
                  <View style={styles.fulfillmentPanel}>
                    <Button
                      title="Volver a la etapa anterior"
                      icon="history"
                      variant="secondary"
                      disabled={fulfilling || canceling}
                      onPress={() => void confirmStepBack()}
                    />
                  </View>
                ) : null}
              </Section>
            ) : null}
            {copyDate ? null : (
              <OrderEditor
                key={`${selectedOrder.id}-editor`}
                order={selectedOrder}
                canEdit={canFulfill && !detailStale}
                onChanged={(message) => {
                  setNotice(message);
                  void refreshAfterChange(selectedOrder);
                }}
              />
            )}
            <BottomSheet
              visible={collecting}
              onClose={() => setCollecting(false)}
              title="¿Cómo te pagaron?"
              footer={
                <Button
                  title={`Registrar ${money(due?.amount, due?.currency)}`}
                  style={styles.grow}
                  loading={savingCollection}
                  onPress={() => void collect()}
                />
              }
            >
              <View style={styles.collect}>
                {cup ? (
                  <Text style={styles.collectNote}>
                    El comprador eligió pagar en CUP: son {money(cup.amount, "cup")}
                    {cup.rate > 0 ? ` a ${cup.rate.toLocaleString("es-ES")}` : ""}, equivalentes a{" "}
                    {money(selectedOrder.total, selectedOrder.currency_code)}.
                  </Text>
                ) : null}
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
                  Hazlo solo si ya tienes el dinero completo. Quedará escrito que lo registraste tú
                  y se avisará al comprador. Para cancelar el pedido después, habría que anular
                  antes el cobro.
                </Text>
              </View>
            </BottomSheet>
            {canCancel ? (
              <Section title="Cancelar pedido">
                <Text style={styles.muted}>
                  Se deshará la preparación, se liberarán las unidades y se avisará al comprador.
                </Text>
                <View style={styles.fulfillmentPanel}>
                  <Button
                    title="Cancelar pedido"
                    variant="danger"
                    disabled={fulfilling || canceling}
                    onPress={() => setAsking("cancel")}
                  />
                </View>
              </Section>
            ) : obstacle ? (
              <Section title="Cancelar pedido">
                <Text style={styles.muted}>
                  {obstacle === "proof"
                    ? "Hay un comprobante sin revisar. Recházalo antes de cancelar."
                    : obstacle === "sent"
                      ? `El pedido ya ${pickup ? "está listo para recoger" : "salió de la tienda"}. Para cancelarlo, pulsa antes «Volver a la etapa anterior».`
                      : canVoid
                        ? "Este pedido está cobrado. Para cancelarlo, anula antes el cobro y devuelve el dinero al cliente."
                        : "Este pedido está cobrado. Quien lleva la tienda puede anular el cobro y después cancelarlo."}
                </Text>
              </Section>
            ) : null}
            <ReasonSheet
              visible={asking !== null}
              title={
                asking === "void"
                  ? "Anular el cobro"
                  : asking === "reject"
                    ? "Rechazar el comprobante"
                    : `¿Cancelar el pedido #${selectedOrder.display_id ?? selectedOrder.id.slice(-6)}?`
              }
              message={
                asking === "void"
                  ? "El cobro no se borra: queda anulado con tu nombre y el motivo, que también leerá el comprador. Si ya te pagó, devuélvele el dinero: AgeStyles no lo mueve."
                  : asking === "reject"
                    ? "El comprador leerá el motivo y podrá enviar otro comprobante."
                    : "Se liberarán las reservas y se avisará al comprador, que leerá el motivo si lo escribes. Los pedidos de otras tiendas seguirán activos. No se puede deshacer."
              }
              confirmLabel={
                asking === "void"
                  ? "Anular cobro"
                  : asking === "reject"
                    ? "Rechazar"
                    : "Cancelar pedido"
              }
              suggestions={asking ? REASONS[asking] : []}
              required={asking !== "cancel"}
              busy={canceling}
              error={reasonError}
              onConfirm={(reason) => void undo(reason)}
              onClose={() => {
                setAsking(null);
                setReasonError("");
              }}
            />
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
    filters: { marginBottom: 14, alignItems: "stretch" },
    footer: { flexDirection: "row", gap: 10 },
    grow: { flex: 1 },
    collect: { gap: 14 },
    collectNote: { color: theme.muted, fontSize: 14, lineHeight: 20 },
  });

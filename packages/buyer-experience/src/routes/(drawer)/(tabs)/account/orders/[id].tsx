import {
  getBuyerOrderActions,
  type BuyerOrderActions,
} from "@agestyles/api-client/buyer-order-actions";
import { mediaVariant } from "@agestyles/api-client/media";
import { Icon } from "@agestyles/icons";
import { Image } from "expo-image";
import { BuyerOrderTools } from "../../../../../components/buyer-order-tools";
import { useStorePhone } from "../../../../../components/order-store-actions";
import { PickupPlace } from "../../../../../components/pickup-place";
import { OrderReceiptButton } from "../../../../../components/order-receipt-button";
import { PurchaseTotal } from "../../../../../components/purchase-total";
import { OrderPayment } from "../../../../../components/order-payment";
import { OrderReviews } from "../../../../../components/order-reviews";
import { Colors } from "../../../../../constants/theme";
import { useCustomer } from "../../../../../context/customer-context";
import { SessionUnreachable } from "../../../../../components/session-unreachable";
import { formatPrice, lineAmount } from "../../../../../lib/format-price";
import { activeTotal, orderNumbers } from "../../../../../lib/order-groups";
import { fulfillmentStatusView } from "../../../../../lib/order-status";
import { Button, Card, KeyValueRow, StatusBadge } from "@agestyles/ui-native";
import { buyerHref, sdk } from "../../../../../config";
import {
  findOrderGroupId,
  getBuyerOrderGroup,
  BuyerOrderGroupDetail,
} from "@agestyles/api-client/buyer-orders";
import { getOrderTracking, OrderTracking } from "@agestyles/api-client/order-tracking";
import { useColorScheme } from "../../../../../hooks/use-color-scheme";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { getStatusLabel, PAYMENT_STATUS_LABELS } from "../../../../../lib/status-labels";
type ThemeColors = (typeof Colors)[keyof typeof Colors];

export default function PurchaseDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { customer, loading: customerLoading, unreachable, checkSession } = useCustomer();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const [group, setGroup] = useState<BuyerOrderGroupDetail | null>(null);
  const [trackingByOrder, setTrackingByOrder] = useState<
    Record<string, (OrderTracking & { pickup?: boolean }) | null>
  >({});
  const [trackingLoading, setTrackingLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<"missing" | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  // The store may have moved the order on while this was in the background.
  const seen = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (seen.current) reload();
      seen.current = true;
    }, [reload]),
  );

  useEffect(() => {
    if (customerLoading || unreachable) return;
    if (!customer) {
      router.replace(
        buyerHref({ pathname: "/(drawer)/(tabs)/account/login", params: { pedido: id } }),
      );
      return;
    }

    let active = true;
    setError(null);
    // Notices name one order; this page shows the whole purchase it belongs to (AG-200).
    const purchase = id.startsWith("order_")
      ? findOrderGroupId(sdk.client, id).then((groupId) => {
          if (!groupId) throw Object.assign(new Error("not found"), { status: 404 });
          return getBuyerOrderGroup(sdk.client, groupId);
        })
      : getBuyerOrderGroup(sdk.client, id);
    purchase
      .then(async ({ order_group }) => {
        if (!active) return;
        setGroup(order_group);
        const entries = await Promise.all(
          order_group.orders.map(async (order) => {
            try {
              const { tracking, pickup } = await getOrderTracking(sdk.client, order.id);
              return [order.id, { ...tracking, pickup }] as const;
            } catch {
              return [order.id, null] as const;
            }
          }),
        );
        if (active) setTrackingByOrder(Object.fromEntries(entries));
      })
      .catch((cause: { status?: number }) => {
        if (cause?.status === 401) void checkSession();
        // Only a «not found» answer means the purchase is not there; anything else can be retried.
        if (active) setError(cause?.status === 404 ? "missing" : "failed");
      })
      .finally(() => {
        if (active) {
          setTrackingLoading(false);
          setLoading(false);
          setRefreshing(false);
        }
      });

    return () => {
      active = false;
    };
  }, [customer, customerLoading, unreachable, checkSession, id, attempt]);

  if (unreachable) return <SessionUnreachable />;
  if (loading || customerLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.tint} />
        <Text style={{ color: colors.icon }}>Cargando compra…</Text>
      </View>
    );
  }

  if (error === "failed") {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text style={[styles.title, { color: colors.text }]}>No pudimos cargar la compra</Text>
        <Text style={[styles.muted, { color: colors.icon }]}>
          Revisa tu conexión e inténtalo de nuevo
        </Text>
        <Button title="Reintentar" onPress={reload} />
      </View>
    );
  }

  if (error || !group) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text style={[styles.title, { color: colors.text }]}>Compra no disponible</Text>
        <Text style={[styles.muted, { color: colors.icon }]}>
          Puede que se haya eliminado o pertenezca a otra cuenta.
        </Text>
      </View>
    );
  }

  const currency = group.orders[0]?.currency_code;
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            reload();
          }}
          tintColor={colors.tint}
        />
      }
    >
      <View style={styles.summary}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {orderNumbers(group.orders)}
        </Text>
        <Text style={{ color: colors.icon }}>
          {new Intl.DateTimeFormat("es-ES", { dateStyle: "long" }).format(
            new Date(group.created_at),
          )}
        </Text>
        <PurchaseTotal value={formatPrice(activeTotal(group), currency)} />
        <OrderReceiptButton groupId={group.id} />
      </View>

      {group.orders.map((order) => (
        <SellerOrder
          key={order.id}
          order={order}
          tracking={trackingByOrder[order.id]}
          trackingLoading={trackingLoading}
          revision={attempt}
          onChanged={reload}
          colors={colors}
        />
      ))}
    </ScrollView>
  );
}

type Order = BuyerOrderGroupDetail["orders"][number];

/** One store's part of the purchase. */
function SellerOrder({
  order,
  tracking,
  trackingLoading,
  revision,
  onChanged,
  colors,
}: {
  order: Order;
  tracking: (OrderTracking & { pickup?: boolean }) | null | undefined;
  trackingLoading: boolean;
  /** Changes each time the page is read again. */
  revision: number;
  onChanged: () => void;
  colors: ThemeColors;
}) {
  const phone = useStorePhone(order.seller?.id);
  const [actions, setActions] = useState<BuyerOrderActions | null>(null);
  useEffect(() => {
    let active = true;
    getBuyerOrderActions(sdk.client, order.id)
      .then((found) => active && setActions(found))
      // Without it the order is still read; only its buttons are missing.
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [order.id, revision]);
  return (
    <Card style={styles.sellerSection}>
      <View style={styles.sellerHeading}>
        <Text style={[styles.sellerName, { color: colors.text }]}>
          {order.seller?.name ?? "Tienda"}
        </Text>
        <Text style={[styles.muted, { color: colors.icon }]}>Pedido #{order.display_id}</Text>
      </View>
      <View style={styles.badges}>
        {(() => {
          const view = fulfillmentStatusView(
            order.status === "canceled"
              ? "canceled"
              : (tracking?.status ?? order.fulfillment_status ?? order.status),
          );
          return <StatusBadge label={view.label} tone={view.tone} icon={view.icon} />;
        })()}
        {/* «authorized» stays after a manual payment is verified: its section below tells. */}
        {order.payment_status && order.payment_status !== "authorized" ? (
          <StatusBadge
            label={getStatusLabel(order.payment_status, PAYMENT_STATUS_LABELS)}
            tone={order.payment_status === "captured" ? "success" : "neutral"}
            icon="creditCard"
          />
        ) : null}
      </View>
      <OrderSteps
        statuses={(tracking?.lines ?? []).map((line) => line.status)}
        fallback={
          order.status === "canceled" ? "canceled" : (order.fulfillment_status ?? order.status)
        }
        pickup={tracking?.pickup === true}
        colors={colors}
      />
      <OrderPayment order={order} onRefresh={onChanged} revision={revision} phone={phone} />
      {order.items.map((item) => (
        <View
          key={item.id}
          style={[
            styles.item,
            {
              borderTopWidth: StyleSheet.hairlineWidth,
              borderColor: colors.border,
              paddingTop: 12,
            },
          ]}
        >
          <LineProduct
            item={item}
            productId={actions?.lines.find(({ id }) => id === item.id)?.product_id ?? null}
            variantId={actions?.lines.find(({ id }) => id === item.id)?.variant_id ?? null}
            colors={colors}
          />
          <Text style={{ color: colors.text }}>
            {formatPrice(lineAmount(item, "total"), order.currency_code)}
          </Text>
          <View style={styles.itemTracking}>
            <Text style={[styles.trackingHeading, { color: colors.text }]}>
              Seguimiento del artículo
            </Text>
            {trackingLoading ? (
              <Text style={{ color: colors.icon }}>Cargando seguimiento…</Text>
            ) : tracking ? (
              <TrackingLine tracking={tracking} itemId={item.id} colors={colors} />
            ) : (
              <Text style={{ color: colors.icon }}>
                No se pudo cargar el seguimiento. Inténtalo de nuevo más tarde.
              </Text>
            )}
          </View>
        </View>
      ))}
      {tracking?.status === "delivered" ? (
        <OrderReviews orderId={order.id} revision={revision} />
      ) : null}
      <OrderBreakdown
        order={order}
        pickup={tracking?.pickup === true}
        note={actions?.delivery_note ?? null}
        colors={colors}
      />
      <BuyerOrderTools
        order={order}
        actions={actions}
        phone={phone}
        stage={tracking?.status}
        onChanged={onChanged}
      />
    </Card>
  );
}

/** Photo and name of a line, which open the product while it exists. */
function LineProduct({
  item,
  productId,
  variantId,
  colors,
}: {
  item: Order["items"][number];
  productId: string | null;
  variantId: string | null;
  colors: ThemeColors;
}) {
  return (
    <Pressable
      disabled={!productId}
      accessibilityRole={productId ? "link" : undefined}
      accessibilityLabel={productId ? `Ver ${item.title}` : undefined}
      onPress={() =>
        router.push(
          buyerHref({
            pathname: "/(drawer)/(tabs)/(home)/product/[id]",
            params: {
              id: productId,
              title: item.title,
              ...(variantId ? { variant: variantId } : {}),
            },
          }),
        )
      }
      style={({ pressed }) => [styles.product, pressed && { opacity: 0.65 }]}
    >
      <View style={[styles.photo, { backgroundColor: colors.surfaceMuted }]}>
        {item.thumbnail ? (
          <Image
            source={{ uri: mediaVariant(item.thumbnail, 400) }}
            accessible={false}
            contentFit="cover"
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <Icon name="package" size={20} color={colors.icon} />
        )}
      </View>
      <View style={styles.productText}>
        <Text style={[styles.itemTitle, { color: productId ? colors.tint : colors.text }]}>
          {item.title}
        </Text>
        {item.variant_title && !/^default/i.test(item.variant_title) ? (
          <Text style={{ color: colors.icon }}>{item.variant_title}</Text>
        ) : null}
        <Text style={{ color: colors.icon }}>Cant. {item.quantity}</Text>
      </View>
    </Pressable>
  );
}

/** What makes the total besides the products, and where the order goes. */
function OrderBreakdown({
  order,
  pickup,
  note,
  colors,
}: {
  pickup: boolean;
  /** What the buyer wrote for the store or whoever delivers. */
  note: string | null;
  order: Order;
  colors: ThemeColors;
}) {
  const shipping = Number(order.shipping_total ?? 0);
  const discount =
    order.item_total === undefined
      ? 0
      : Math.round((Number(order.item_total) + shipping - Number(order.total)) * 100) / 100;
  const address = order.shipping_address;
  const who = [address?.first_name, address?.last_name].filter(Boolean).join(" ");
  return (
    <View
      style={{
        gap: 4,
        paddingTop: 12,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderColor: colors.border,
      }}
    >
      {shipping > 0 ? (
        <KeyValueRow label="Entrega" value={formatPrice(shipping, order.currency_code)} />
      ) : null}
      {discount > 0 ? (
        <KeyValueRow label="Descuento" value={`-${formatPrice(discount, order.currency_code)}`} />
      ) : null}
      <KeyValueRow label="Total" value={formatPrice(order.total, order.currency_code)} />
      {pickup ? (
        order.seller ? (
          <PickupPlace sellerId={order.seller.id} contact />
        ) : null
      ) : address?.address_1 ? (
        <Text style={{ color: colors.icon, marginTop: 4 }}>
          Entrega a domicilio ·{" "}
          {[who, address.address_1, address.city, address.phone].filter(Boolean).join(" · ")}
        </Text>
      ) : null}
      {note ? <Text style={{ color: colors.icon }}>Tu nota: {note}</Text> : null}
    </View>
  );
}

const STEPS = ["Pedido recibido", "En preparación", "Listo", "Despachado", "Entregado"] as const;
const NEXT_HINT = [
  "La tienda empezará a preparar tu pedido.",
  "La tienda está preparando tus artículos.",
  "Tu pedido está listo; la tienda lo despachará pronto.",
  "Tu pedido va en camino. Confirma la recepción con la tienda.",
  "",
];
const PICKUP_STEPS = [
  "Pedido recibido",
  "En preparación",
  "Listo para recoger",
  "Listo para recoger",
  "Recogido",
] as const;
const PICKUP_HINT = [
  "La tienda empezará a preparar tu pedido.",
  "La tienda está preparando tus artículos.",
  "Ya puedes pasar a recogerlo por la tienda.",
  "Ya puedes pasar a recogerlo por la tienda.",
  "",
];
/** How far along (0–4) a tracking/fulfillment status is. */
const STEP_OF: Record<string, number> = {
  not_fulfilled: 0,
  unprepared: 0,
  preparing: 1,
  partially_prepared: 1,
  partially_fulfilled: 1,
  ready: 2,
  fulfilled: 2,
  partially_shipped: 3,
  shipped: 3,
  partially_delivered: 3,
  delivered: 4,
};

/** Order progress as a short list of steps, so the buyer sees what is done and what comes next. */
function OrderSteps({
  statuses,
  fallback,
  pickup,
  colors,
}: {
  pickup: boolean;
  statuses: string[];
  fallback: string;
  colors: ThemeColors;
}) {
  if (fallback === "canceled" || statuses.includes("canceled")) return null;
  const known = (statuses.length ? statuses : [fallback]).map((status) => STEP_OF[status] ?? 0);
  const current = Math.min(...known);
  const steps = pickup ? PICKUP_STEPS : STEPS;
  const hint = pickup ? PICKUP_HINT : NEXT_HINT;
  return (
    <View
      style={[styles.steps, { backgroundColor: colors.surfaceMuted }]}
      accessible
      accessibilityLabel={`Seguimiento: ${steps[current]}, paso ${current + 1} de ${STEPS.length}. ${hint[current]}`}
    >
      <View style={styles.sellerHeading}>
        <Text style={{ fontWeight: "700", color: colors.text }}>{steps[current]}</Text>
        <Text style={{ fontSize: 13, color: colors.icon }}>
          Paso {current + 1} de {STEPS.length}
        </Text>
      </View>
      <View style={styles.track}>
        {STEPS.map((label, i) => (
          <View
            key={label}
            style={[
              styles.segment,
              { backgroundColor: i <= current ? colors.tint : colors.border },
            ]}
          />
        ))}
      </View>
      {current < STEPS.length - 1 ? (
        <Text style={{ color: colors.icon, fontSize: 13 }}>{hint[current]}</Text>
      ) : null}
    </View>
  );
}

function TrackingLine({
  tracking,
  itemId,
  colors,
}: {
  tracking: OrderTracking;
  itemId: string;
  colors: ThemeColors;
}) {
  const line = tracking.lines.find((entry) => entry.line_item_id === itemId);
  if (!line)
    return (
      <Text style={{ color: colors.icon }}>
        No hay información de seguimiento disponible para este artículo.
      </Text>
    );

  const shipments = line.shipments.flatMap((shipment) =>
    shipment.tracking.map((label) => ({ number: label.tracking_number, url: label.tracking_url })),
  );

  return (
    <View style={styles.trackingDetails}>
      <Text style={{ color: colors.icon }}>
        {line.status === "shipped" ? "Enviado" : getStatusLabel(line.status)}
        {line.shipped_quantity > 0
          ? ` · ${line.shipped_quantity} de ${line.quantity} ${line.quantity === 1 ? "unidad" : "unidades"}`
          : line.preparing_quantity + line.ready_quantity > 0
            ? ` · ${Math.min(line.quantity, line.preparing_quantity + line.ready_quantity)} de ${line.quantity} en preparación`
            : ""}
      </Text>
      {shipments.map(({ number, url }, index) => {
        const safeUrl = url && /^https:\/\//i.test(url) ? url : null;
        return safeUrl ? (
          <Pressable
            key={`${number}-${index}`}
            accessibilityRole="link"
            accessibilityLabel={`Abrir seguimiento del envío ${number}`}
            onPress={() => {
              void Linking.openURL(safeUrl).catch(() => undefined);
            }}
            hitSlop={8}
          >
            <Text style={[styles.trackingLink, { color: colors.tint }]}>{number}</Text>
          </Pressable>
        ) : (
          <Text key={`${number}-${index}`} style={{ color: colors.icon }}>
            {number}
          </Text>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { width: "100%", maxWidth: 760, alignSelf: "center", padding: 16, gap: 8 },
  summary: { gap: 8, paddingBottom: 14 },
  title: { fontSize: 24, fontWeight: "700", letterSpacing: -0.4, marginBottom: 6 },
  sellerSection: { marginBottom: 12 },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  steps: { padding: 12, borderRadius: 12, gap: 8 },
  track: { flexDirection: "row", gap: 4 },
  segment: { height: 5, borderRadius: 4, flex: 1 },
  sellerHeading: {
    flexDirection: "row",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  sellerName: { fontSize: 17, fontWeight: "600" },
  muted: { fontSize: 14 },
  item: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
  product: { flex: 1, minWidth: 200, flexDirection: "row", alignItems: "center", gap: 12 },
  productText: { flex: 1, gap: 2 },
  photo: {
    width: 56,
    height: 56,
    borderRadius: 10,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  itemTitle: { fontSize: 15 },
  itemTracking: { width: "100%", gap: 4, paddingTop: 4 },
  trackingHeading: { fontSize: 13, fontWeight: "600" },
  trackingDetails: { gap: 4 },
  trackingLink: { textDecorationLine: "underline", minHeight: 24, paddingVertical: 2 },
  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24, gap: 14 },
});

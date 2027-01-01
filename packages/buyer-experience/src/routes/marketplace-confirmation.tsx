import {
  activeTotal,
  getBuyerOrderGroup,
  type BuyerOrderGroupDetail,
} from "@agestyles/api-client/buyer-orders";
import { Icon } from "@agestyles/icons";
import { Button, Card, useReducedMotion, useUiTheme } from "@agestyles/ui-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  Animated,
  Easing,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Colors } from "../constants/theme";
import { BrandLockup } from "../components/brand-lockup";
import { PickupPlace } from "../components/pickup-place";
import { StoreLink } from "../components/product-extras";
import { PurchaseTotal } from "../components/purchase-total";
import { PurchasePaymentDetails } from "../components/store-payment-details";
import { formatPrice } from "../lib/format-price";
import { OrderReceiptButton } from "../components/order-receipt-button";
import { useCustomer } from "../context/customer-context";
import { buyerHref, sdk } from "../config";
import type { DeviceOrder } from "../lib/device-orders";
import { deviceOrders } from "../lib/device-orders-store";
import { orderWhatsAppUrl } from "../components/order-store-actions";
import { orderSellerNames, orderWhatsAppLinks } from "../lib/order-whatsapp";
import {
  confirmedOrderNumbers,
  confirmedSummary,
  confirmedStoreCount,
  orderNumbers,
  restorePurchase,
} from "../lib/purchase-confirmation";
import { PAYMENT_STATUS_LABELS } from "../lib/status-labels";

const ordersPath = "/(drawer)/(tabs)/account/orders";
const homePath = "/(drawer)/(tabs)/(home)";
const seen = new Set<string>();
const confetti = [-78, -55, -32, -12, 14, 33, 57, 78];

function Celebration({ receiptId }: { receiptId: string }) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(1));
  const { color } = useUiTheme();
  useEffect(() => {
    if (reduced || seen.has(receiptId)) {
      progress.setValue(1);
      return;
    }
    if (seen.size >= 100) seen.delete(seen.values().next().value ?? "");
    seen.add(receiptId);
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 680,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
      isInteraction: false,
    });
    animation.start();
    return () => animation.stop();
  }, [progress, receiptId, reduced]);

  if (reduced) return null;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.confettiLayer}
    >
      {confetti.map((x, i) => (
        <Animated.View
          key={x}
          style={[
            styles.confetti,
            {
              backgroundColor: i % 2 ? color.success : color.text,
              opacity: progress.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.8, 0] }),
              transform: [
                { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [0, x] }) },
                {
                  translateY: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, -18 - (i % 3) * 9],
                  }),
                },
                { rotate: `${i * 19}deg` },
              ],
            },
          ]}
        />
      ))}
    </View>
  );
}

type OwnedGroup = {
  groupId: string;
  customerId: string;
  detail: BuyerOrderGroupDetail | null;
};

export default function MarketplaceConfirmation() {
  const params = useLocalSearchParams<{ groupId?: string }>();
  const groupId =
    typeof params.groupId === "string" && /^og_[a-z0-9]+$/i.test(params.groupId)
      ? params.groupId
      : undefined;
  const { color, scheme } = useUiTheme();
  const { top } = useSafeAreaInsets();
  const { customer, loading } = useCustomer();
  const customerId = customer?.id ?? null;
  const router = useRouter();
  const [lookup, setLookup] = useState<OwnedGroup | null>(null);
  useEffect(() => {
    if (loading || !customerId || !groupId) return;
    let current = true;
    void getBuyerOrderGroup(sdk.client, groupId)
      .then(({ order_group }) => {
        if (current)
          setLookup({
            groupId,
            customerId,
            detail: order_group?.id === groupId ? order_group : null,
          });
      })
      .catch(() => {
        if (current) setLookup({ groupId, customerId, detail: null });
      });
    return () => {
      current = false;
    };
  }, [customerId, groupId, loading]);

  // A guest who reloads: the purchase is no longer in memory, but this device kept it (AG-304).
  const [kept, setKept] = useState<{ groupId: string; order: DeviceOrder | null } | null>(null);
  const asksDevice =
    !loading && !customerId && Boolean(groupId) && !confirmedStoreCount(groupId, null);
  useEffect(() => {
    if (!asksDevice || !groupId) return;
    let current = true;
    void deviceOrders.list().then((orders) => {
      if (!current) return;
      const order = orders.find((entry) => entry.groupId === groupId) ?? null;
      if (order) restorePurchase(order);
      setKept({ groupId, order });
    });
    return () => {
      current = false;
    };
  }, [asksDevice, groupId]);
  const restored = !customerId && kept?.groupId === groupId ? kept?.order : null;

  const matchingLookup =
    !loading && lookup?.customerId === customerId && lookup?.groupId === groupId ? lookup : null;
  const detail = matchingLookup?.detail;
  const pending =
    loading ||
    Boolean(customerId && groupId && !matchingLookup) ||
    (asksDevice && kept?.groupId !== groupId);
  const localStores = loading ? undefined : confirmedStoreCount(groupId, customerId);
  const confirmed = Boolean(localStores || detail);
  const links = !localStores
    ? []
    : restored
      ? restored.stores.flatMap(({ id, name, number, whatsapp }) => {
          const url = orderWhatsAppUrl(
            { sellerId: id, name, number, currency: null, total: null, lines: [] },
            whatsapp,
          );
          return url ? [{ sellerId: id, sellerName: name ?? "la tienda", url }] : [];
        })
      : orderWhatsAppLinks(groupId);
  const storeCount = detail?.seller_count || localStores;
  const sellerOrders = detail?.orders ?? [];
  // The number of each store's order is the one its team sees; the group's id means nothing to it.
  const numbers = {
    ...confirmedOrderNumbers(loading ? undefined : groupId, customerId),
    ...orderNumbers(sellerOrders),
  };
  const listed = Object.values(numbers).sort((a, b) => a - b);
  const knownSellers = sellerOrders.filter((order) => order.seller?.name?.trim());
  // Guest and temporarily offline receipts may include verified contacts in memory, but
  // a missing contact never means the store was absent from the order.
  const knownSellerIds = new Set(knownSellers.map((order) => order.seller?.id));
  const summary = confirmedSummary(loading ? undefined : groupId, customerId);
  const pickup = summary?.pickup;
  const pickups = summary?.pickups ?? [];
  const amount = detail ? activeTotal(detail) : summary?.total;
  const currency = sellerOrders[0]?.currency_code ?? summary?.currency;
  const total = amount && currency ? formatPrice(amount, currency) : null;
  const several = (storeCount ?? 1) > 1;
  const store = several ? "cada tienda" : "la tienda";
  // Nothing has been paid yet: it is said here, once, and in the order it happens.
  const steps = [
    links.length
      ? links.length < (storeCount ?? 1)
        ? "Escribe a las tiendas para acordar cómo pagas; el teléfono de las demás está en su página. Todavía no has pagado nada."
        : `Escribe a ${store} para acordar cómo pagas. Todavía no has pagado nada.`
      : `Acuerda el pago con ${store}: su contacto está en su página. Todavía no has pagado nada.`,
    several ? "Cada una prepara su parte del pedido." : "La tienda prepara tu pedido.",
    pickup === undefined || (!pickup && pickups.length)
      ? customer
        ? "Te avisamos cuando cambie su estado."
        : "La tienda te avisa cuando esté listo."
      : pickup
        ? `Pasa a recogerlo cuando esté listo.${customer ? " En Mis pedidos lo verás como «Listo para recoger»." : ""}`
        : "Te lo llevan a la dirección que indicaste.",
  ];
  // Not in the account yet: without one, this device and the email are all that is left of it.
  const guest = !loading && !customer && Boolean(localStores);
  const localSellers = localStores
    ? (restored
        ? restored.stores.flatMap(({ id, name }) => (name ? [{ id, name }] : []))
        : orderSellerNames(groupId)
      )
        .filter((seller) => !knownSellerIds.has(seller.id))
        .sort((a, b) => (numbers[a.id] ?? 0) - (numbers[b.id] ?? 0))
    : [];

  const names = new Map([
    ...localSellers.map(({ id, name }) => [id, name] as const),
    ...knownSellers.flatMap(({ seller }) => (seller ? [[seller.id, seller.name] as const] : [])),
  ]);

  return (
    // Without a header, the page would go under the phone's clock.
    <View style={{ flex: 1, paddingTop: top, backgroundColor: Colors[scheme].background }}>
      <ScrollView contentContainerStyle={styles.content}>
        <Stack.Screen options={{ title: "Confirmación del pedido" }} />
        <Card style={styles.card}>
          <View style={styles.brand}>
            <BrandLockup ink={color.text} />
          </View>
          {confirmed ? (
            <>
              <View style={styles.hero}>
                <View style={[styles.successMark, { backgroundColor: color.successSoft }]}>
                  <Icon name="check" size={29} color={color.success} />
                </View>
                {localStores && groupId && !restored ? <Celebration receiptId={groupId} /> : null}
                <Text accessibilityRole="header" style={[styles.heading, { color: color.text }]}>
                  ¡Pedido confirmado!
                </Text>
                <Text style={[styles.intro, { color: color.muted }]}>
                  {storeCount && storeCount > 1
                    ? "Cada tienda gestiona su parte de la compra."
                    : "Tu pedido quedó registrado."}
                </Text>
              </View>
              <View style={[styles.section, { backgroundColor: color.quietSurface }]}>
                <Text style={[styles.meta, { color: color.muted }]}>
                  {listed.length > 1 ? "Números de pedido" : "Número de pedido"}
                </Text>
                <Text
                  selectable
                  style={[listed.length ? styles.number : styles.reference, { color: color.text }]}
                >
                  {listed.length ? listed.map((number) => `#${number}`).join(" · ") : groupId}
                </Text>
                {listed.length ? (
                  <Text style={[styles.help, { color: color.muted }]}>
                    Díselo a la tienda si le escribes: ella lo ve con el mismo número.
                  </Text>
                ) : null}
              </View>
              {total ? <PurchaseTotal value={total} /> : null}
              <PurchasePaymentDetails groupId={groupId} />
              <View style={styles.stores}>
                <Text
                  accessibilityRole="header"
                  style={[styles.sectionTitle, { color: color.text }]}
                >
                  {storeCount ? `Tiendas · ${storeCount}` : "Tiendas"}
                </Text>
                {knownSellers.map(({ id, seller, payment_status }) => (
                  <View key={id} style={[styles.storeRow, { borderColor: color.border }]}>
                    <Icon name="store" size={18} color={color.muted} />
                    <View style={styles.storeText}>
                      <Text style={[styles.reference, { color: color.text }]}>
                        {seller?.name?.trim()}
                        {listed.length > 1 && seller && numbers[seller.id]
                          ? ` · Pedido #${numbers[seller.id]}`
                          : ""}
                      </Text>
                      {payment_status &&
                      payment_status !== "authorized" &&
                      PAYMENT_STATUS_LABELS[payment_status] ? (
                        <Text style={[styles.help, { color: color.muted }]}>
                          {PAYMENT_STATUS_LABELS[payment_status]}
                        </Text>
                      ) : null}
                    </View>
                    {seller ? (
                      <StoreLink seller={seller} label="Ver tienda" fromQuickView inline />
                    ) : null}
                  </View>
                ))}
                {localSellers.map(({ id, name }) => (
                  <View key={id} style={[styles.storeRow, { borderColor: color.border }]}>
                    <Icon name="store" size={18} color={color.muted} />
                    <Text style={[styles.reference, styles.storeText, { color: color.text }]}>
                      {name}
                      {listed.length > 1 && numbers[id] ? ` · Pedido #${numbers[id]}` : ""}
                    </Text>
                    <StoreLink seller={{ id, name }} label="Ver tienda" fromQuickView inline />
                  </View>
                ))}
                {knownSellerIds.size + localSellers.length < (storeCount || 1) ? (
                  <Text
                    accessibilityLiveRegion="polite"
                    style={[styles.help, { color: color.muted }]}
                  >
                    {pending
                      ? "Cargando los nombres de las tiendas…"
                      : "No se pudieron mostrar todos los nombres de las tiendas."}
                  </Text>
                ) : null}
              </View>
              <View style={styles.stores}>
                <Text
                  accessibilityRole="header"
                  style={[styles.sectionTitle, { color: color.text }]}
                >
                  Qué hacer ahora
                </Text>
                {steps.map((step, index) => (
                  <View key={step} style={styles.step}>
                    <View style={[styles.stepMark, { backgroundColor: color.quietSurface }]}>
                      <Text style={[styles.reference, { color: color.text }]}>{index + 1}</Text>
                    </View>
                    <Text style={[styles.stepText, { color: color.text }]}>{step}</Text>
                  </View>
                ))}
              </View>
              {pickups.map((sellerId) => (
                <PickupPlace
                  key={sellerId}
                  sellerId={sellerId}
                  name={several ? names.get(sellerId) : undefined}
                  contact
                />
              ))}
              {links.map((link) => (
                <Button
                  key={link.sellerId}
                  icon="send"
                  title={`Consultar a ${link.sellerName} por WhatsApp`}
                  onPress={() => void Linking.openURL(link.url).catch(() => undefined)}
                />
              ))}
            </>
          ) : (
            <>
              <Text accessibilityRole="header" style={[styles.heading, { color: color.text }]}>
                {pending ? "Consultando el pedido…" : "No podemos confirmar este pedido"}
              </Text>
              {!pending ? (
                <Text style={[styles.help, { color: color.text }]}>
                  {customer
                    ? "Revisa Mis pedidos antes de volver a comprar."
                    : "Si ya compraste, mira «Mis pedidos» en este dispositivo o tu correo antes de repetirla."}
                </Text>
              ) : null}
            </>
          )}
          {guest ? (
            <View style={[styles.section, { backgroundColor: color.quietSurface }]}>
              <Text style={[styles.reference, { color: color.text }]}>Compraste sin cuenta</Text>
              <Text style={[styles.help, { color: color.muted }]}>
                Guardamos el pedido en este dispositivo, en «Mis pedidos». Para seguirlo desde
                cualquier sitio, crea una cuenta con el mismo correo y abre el enlace que te
                enviamos
                {summary?.email ? ` a ${summary.email}` : ""}.
              </Text>
              <Button
                title="Crear cuenta para seguir este pedido"
                variant="secondary"
                onPress={() =>
                  router.push(
                    buyerHref({
                      pathname: "/(drawer)/(tabs)/account/register",
                      params: summary?.email ? { correo: summary.email } : {},
                    }),
                  )
                }
              />
            </View>
          ) : null}
          <View style={styles.actions}>
            {customer && detail && groupId ? <OrderReceiptButton groupId={groupId} /> : null}
            {!pending || confirmed ? (
              <Button
                title="Ver mis pedidos"
                variant={links.length ? "secondary" : "primary"}
                onPress={() => router.replace(buyerHref(ordersPath), { withAnchor: true })}
              />
            ) : null}
            <Button
              title={confirmed ? "Seguir comprando" : "Volver al catálogo"}
              variant="secondary"
              onPress={() => router.replace(buyerHref(homePath))}
            />
          </View>
        </Card>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: "center", padding: 16 },
  card: { width: "100%", maxWidth: 620, alignSelf: "center", padding: 20, gap: 16 },
  brand: { alignSelf: "center" },
  hero: { alignItems: "center", gap: 8 },
  successMark: { padding: 14, borderRadius: 32 },
  heading: { textAlign: "center", fontSize: 26, fontWeight: "700" },
  intro: { textAlign: "center", fontSize: 14, lineHeight: 20 },
  section: { borderRadius: 12, padding: 12, gap: 4 },
  meta: { fontSize: 13, fontWeight: "600" },
  number: { fontSize: 22, fontWeight: "700", fontVariant: ["tabular-nums"] },
  reference: { fontSize: 14, fontWeight: "600" },
  stores: { gap: 8 },
  sectionTitle: { fontSize: 17, fontWeight: "700" },
  storeRow: {
    minHeight: 44,
    gap: 10,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    padding: 10,
    borderRadius: 10,
  },
  storeText: { flex: 1, minWidth: 0, gap: 3 },
  step: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  stepMark: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  stepText: { flex: 1, fontSize: 15, lineHeight: 21, paddingTop: 3 },
  help: { fontSize: 13, lineHeight: 19 },
  actions: { gap: 8 },
  confettiLayer: { position: "absolute", top: 28, left: "50%" },
  confetti: { position: "absolute", width: 6, height: 9, borderRadius: 2 },
});

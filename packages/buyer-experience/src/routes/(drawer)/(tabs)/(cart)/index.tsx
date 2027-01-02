import { PurchaseTotal } from "../../../../components/purchase-total";
import { ProductDetail } from "../../../../components/product-detail";
import { CartItem } from "../../../../components/cart-item";
import { appliedCouponCode } from "../../../../lib/checkout-summary";
import { CartCoupon } from "../../../../components/cart-coupon";
import { Loading } from "../../../../components/loading";
import { useCart } from "../../../../context/cart-context";
import { useCartOffers } from "../../../../hooks/use-cart-offers";
import { useOfferDiscounts } from "../../../../hooks/use-offer-discounts";
import { lineDiscount } from "../../../../lib/line-discount";
import { similarHref } from "../../../../lib/similar-products";
import { keepLineOrder } from "../../../../lib/cart-queue";
import { cartProblems, linesByStore, problemMessage } from "../../../../lib/cart-stock";
import { StoreLink } from "../../../../components/product-extras";
import { useCurrency } from "../../../../hooks/use-currency";
import { formatPrice, lineAmount } from "../../../../lib/format-price";
import { rateSourceLine } from "@agestyles/api-client/exchange-rate";
import { Icon } from "@agestyles/icons";
import { Button, KeyValueRow, useToast, useUiTheme } from "@agestyles/ui-native";
import { RateInfo } from "../../../../components/rate-info";
import { useFocusEffect, useRouter } from "expo-router";
import React from "react";
import { FlatList, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { buyerHref } from "../../../../config";
import { Colors } from "../../../../constants/theme";
import { useResponsive } from "../../../../hooks/use-responsive";

/**
 * Cart (reference POS style): line rows, totals pinned at the bottom with two actions. In a wide
 * browser the summary (coupon, totals, actions) is a column on the right, beside the products.
 */
export default function CartScreen() {
  const [detail, setDetail] = React.useState<{
    id: string;
    variant?: string;
    offer?: string;
  } | null>(null);
  const { color, scheme } = useUiTheme();
  const canvas = Colors[scheme].background;
  const { isWideWeb } = useResponsive();
  const { height, fontScale } = useWindowDimensions();
  const router = useRouter();
  const { cart, updateItemQuantity, removeItem, loading, error, retryCart } = useCart();
  const money = useCurrency();
  const discounts = useOfferDiscounts(cart?.items);
  const [couponBusy, setCouponBusy] = React.useState(false);
  const toast = useToast();
  const { offers, check } = useCartOffers(cart);
  const [checking, setChecking] = React.useState(false);
  const order = React.useRef<string[]>([]);
  const itemsForDisplay = cart?.items;
  const model = React.useMemo(() => {
    const items = itemsForDisplay ?? [];
    const problems = cartProblems(items, offers);
    const stores = linesByStore(keepLineOrder(items, order.current), offers);
    return {
      problems,
      stores,
      rows: stores.flatMap((group) => group.lines),
      headings: new Map(stores.map((group) => [group.lines[0].id, group])),
      units: items.reduce((sum, item) => sum + item.quantity, 0),
    };
  }, [itemsForDisplay, offers]);
  // Remember the last visible ordering after commit, not from an abandoned render.
  React.useEffect(() => {
    if (model.rows.length) order.current = model.rows.map(({ id }) => id);
  }, [model]);
  // Someone else may have bought the last one while the cart was not on screen.
  useFocusEffect(React.useCallback(() => void check(), [check]));

  if (loading && !cart) return <Loading message="Cargando carrito…" />;

  if (!cart && error)
    return (
      <View style={[styles.empty, { backgroundColor: canvas }]}>
        <Text accessibilityRole="alert" style={[styles.emptyText, { color: color.text }]}>
          {error}
        </Text>
        <Button title="Reintentar" onPress={retryCart} />
      </View>
    );

  if (!cart?.items?.length) {
    return (
      <View style={[styles.empty, { backgroundColor: canvas }]}>
        <View style={[styles.emptyMark, { backgroundColor: color.surface }]}>
          <Icon name="shoppingBag" size={32} color={color.action} />
        </View>
        <Text style={[styles.emptyTitle, { color: color.text }]}>Tu carrito está vacío</Text>
        <Text style={[styles.emptyText, { color: color.muted }]}>
          Añade productos desde el catálogo para empezar.
        </Text>
        <Button
          title="Explorar productos"
          onPress={() => router.navigate(buyerHref("/(drawer)/(tabs)/(home)"))}
        />
      </View>
    );
  }

  // Little room (a small phone, large text, the keyboard open): the coupon and the breakdown go
  // with the products, and only the total and the buttons stay fixed.
  const items = cart.items;
  const tight = !isWideWeb && height / fontScale < 640;
  const currency = cart.currency_code;
  // The cart can mix stores with different rates: here the platform's rate is a reference; the
  // exact amount of each store is fixed when the order is placed.
  const totalLines = (currency ?? "").toLowerCase() === "usd" ? money.lines(cart.total) : null;
  // Everything here is in the store's currency, as when paying; the CUP amount is a reference even
  // for who browses in CUP. A total in CUP under lines in USD did not add up (AG-200).
  const cup = (money.display === "cup" ? totalLines?.primary : totalLines?.secondary) ?? null;
  const platform = money.rates?.platform ?? null;
  const cupSource =
    cup && platform
      ? rateSourceLine({ base_currency: "usd", currency_code: "cup", ...platform })
      : null;
  const appliedCoupon = appliedCouponCode(cart.promotions);
  const { units, problems, stores, headings, rows } = model;

  const pay = async () => {
    setChecking(true);
    try {
      const problem = problemMessage(items, cartProblems(items, await check()));
      if (problem) toast.show(problem, "error");
      else router.push(buyerHref("/checkout"));
    } finally {
      setChecking(false);
    }
  };

  const breakdown = (
    <>
      <CartCoupon appliedCode={appliedCoupon} busy={couponBusy} setBusy={setCouponBusy} />
      <KeyValueRow label="Subtotal" value={formatPrice(cart.item_subtotal, currency)} />
      {cart.discount_total ? (
        <KeyValueRow label="Descuento" value={`-${formatPrice(cart.discount_total, currency)}`} />
      ) : null}
      {cart.shipping_total ? (
        <KeyValueRow label="Envío" value={formatPrice(cart.shipping_total, currency)} />
      ) : null}
    </>
  );

  return (
    <View style={[styles.screen, isWideWeb && styles.screenWide, { backgroundColor: canvas }]}>
      <FlatList
        style={isWideWeb ? styles.listWide : undefined}
        data={rows}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.list, isWideWeb && styles.listInset]}
        ListHeaderComponent={
          <View style={styles.listHeading}>
            <Icon name="shoppingBag" size={18} color={color.action} />
            <Text
              style={{ color: color.text, fontSize: 17, fontWeight: "700" }}
            >{`${units} ${units === 1 ? "artículo" : "artículos"}`}</Text>
            {stores.length > 1 ? (
              <Text style={{ flex: 1, textAlign: "right", color: color.muted, fontSize: 13 }}>
                Cada tienda cobra su entrega
              </Text>
            ) : null}
          </View>
        }
        ListFooterComponent={tight ? <View style={styles.breakdown}>{breakdown}</View> : null}
        renderItem={({ item }) => {
          const id = item.product_id ?? item.variant?.product_id ?? item.variant?.product?.id;
          const offer = item.metadata?.offer_id;
          const group = headings.get(item.id);
          const categories = (item.product?.categories ?? []).map((category) => category.id);
          return (
            <>
              {group?.store ? (
                <View style={styles.store}>
                  <View style={styles.storeName}>
                    <StoreLink seller={group.store} fromQuickView />
                  </View>
                  {stores.length > 1 ? (
                    <Text style={[styles.storeTotal, { color: color.text }]}>
                      {formatPrice(
                        group.lines.reduce((sum, line) => sum + (lineAmount(line) ?? 0), 0),
                        currency,
                      )}
                    </Text>
                  ) : null}
                </View>
              ) : null}
              <CartItem
                item={item}
                problem={problems.get(item.id)}
                onSimilar={
                  categories.length ? () => router.navigate(similarHref(categories)) : undefined
                }
                discount={lineDiscount(item, discounts)}
                onOpen={
                  id
                    ? () =>
                        setDetail({
                          id,
                          variant: item.variant_id ?? item.variant?.id,
                          offer: typeof offer === "string" ? offer : undefined,
                        })
                    : undefined
                }
                currencyCode={currency}
                onUpdateQuantity={(quantity) =>
                  updateItemQuantity(item.id, quantity, 400).catch(() => undefined)
                }
                onRemove={() => void removeItem(item.id).catch(() => undefined)}
              />
            </>
          );
        }}
      />
      <View
        style={[
          styles.footer,
          isWideWeb && styles.footerWide,
          {
            backgroundColor: color.surface,
            borderTopColor: color.border,
            borderColor: color.border,
          },
        ]}
      >
        {isWideWeb ? (
          <Text accessibilityRole="header" style={[styles.summaryTitle, { color: color.text }]}>
            Resumen
          </Text>
        ) : null}
        {tight ? null : breakdown}
        <PurchaseTotal
          value={formatPrice(cart.total, currency)}
          animation={
            typeof cart.total === "number" && currency
              ? {
                  value: cart.total,
                  format: (value) => formatPrice(value, currency),
                  scope: `${cart.id}:${cart.region_id}:${currency.toUpperCase()}`,
                  enabled: !error,
                }
              : undefined
          }
        />
        {cup ? (
          cupSource ? (
            <RateInfo text={cupSource} rate={totalLines?.appliedRate}>
              <Text style={[styles.cup, { color: color.muted }]}>
                {cup}
                {" · referencia"}
              </Text>
            </RateInfo>
          ) : (
            <Text style={[styles.cup, { color: color.muted }]}>
              {cup}
              {" · referencia"}
            </Text>
          )
        ) : null}
        <View style={[styles.actions, isWideWeb && styles.actionsWide]}>
          <Button
            title={isWideWeb ? "Seguir comprando" : "Ver catálogo"}
            variant="secondary"
            onPress={() => router.navigate(buyerHref("/(drawer)/(tabs)/(home)"))}
            style={styles.action}
          />
          <Button
            title="Ir a pagar"
            disabled={couponBusy}
            onPress={() => void pay()}
            loading={loading || checking}
            style={styles.action}
          />
        </View>
      </View>
      {detail && (
        <ProductDetail
          layout="sheet"
          productId={detail.id}
          initialVariantId={detail.variant}
          initialOfferId={detail.offer}
          onClose={() => setDetail(null)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  screenWide: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 24,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  listWide: { flex: 1, alignSelf: "stretch" },
  footerWide: {
    width: 380,
    marginTop: 16,
    borderTopWidth: 1,
    borderWidth: 1,
    borderRadius: 16,
    paddingTop: 18,
    paddingHorizontal: 18,
  },
  summaryTitle: { fontSize: 18, fontWeight: "700", marginBottom: 8 },
  actionsWide: { flexDirection: "column-reverse" },
  breakdown: { gap: 2, paddingTop: 6 },
  listHeading: { flexDirection: "row", gap: 8, alignItems: "center", marginBottom: 12 },
  // The screen already has the margin of the heading above it.
  listInset: { paddingHorizontal: 0 },
  list: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 24 },
  store: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 44,
    paddingHorizontal: 2,
  },
  storeName: { flex: 1 },
  storeTotal: { fontSize: 15, fontWeight: "700", fontVariant: ["tabular-nums"] },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 20,
    gap: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  cup: { fontSize: 12, textAlign: "right", marginTop: 3 },
  cupSource: { fontSize: 11, textAlign: "right", marginBottom: 8 },
  actions: { flexDirection: "row", gap: 12, marginTop: 10 },
  action: { flex: 1 },
  empty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 12,
  },
  emptyMark: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { fontSize: 22, fontWeight: "700" },
  emptyText: { fontSize: 15, textAlign: "center", marginBottom: 8 },
});

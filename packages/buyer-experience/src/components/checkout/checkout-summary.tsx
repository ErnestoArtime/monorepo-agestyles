import { PurchaseTotal } from "../purchase-total";
import type { HttpTypes } from "@medusajs/types";
import { Card, KeyValueRow, PriceNow } from "@agestyles/ui-native";
import { mediaVariant } from "@agestyles/api-client/media";
import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import { useCurrency } from "../../hooks/use-currency";
import { useOfferDiscounts } from "../../hooks/use-offer-discounts";
import { formatPrice, lineAmount } from "../../lib/format-price";
import { lineDiscount } from "../../lib/line-discount";

import type { checkoutAmounts } from "../../lib/checkout-summary";

/** One breakdown for all checkout steps; compact on narrow screens. */
export function CheckoutSummary({
  cart,
  amounts,
  compact = false,
}: {
  cart: HttpTypes.StoreCart;
  amounts: ReturnType<typeof checkoutAmounts>;
  compact?: boolean;
}) {
  const colors = Colors[useColorScheme() ?? "light"];
  const currency = cart.currency_code;
  const [expanded, setExpanded] = useState(false);
  const items = cart.items ?? [];
  const discounts = useOfferDiscounts(items);
  const money = useCurrency();
  // As in the cart: the exact amount in CUP of each store is fixed when the order is placed.
  const inCup = currency?.toLowerCase() === "usd" ? money.lines(amounts.total) : null;
  const cup = money.display === "cup" ? inCup?.primary : inCup?.secondary;
  const visible = compact && !expanded ? items.slice(0, 1) : items;
  return (
    <Card style={[styles.card, compact ? styles.compact : styles.wide]}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        Tu pedido
      </Text>
      {visible.map((item) => {
        const thumbnail = item.thumbnail || item.variant?.product?.thumbnail;
        const variant =
          item.variant_title && item.variant_title !== "Default" ? item.variant_title : null;
        const discount = lineDiscount(item, discounts);
        return (
          <View key={item.id} style={styles.line}>
            {thumbnail ? (
              <Image
                source={{ uri: mediaVariant(thumbnail, 400) }}
                accessible={false}
                contentFit="cover"
                style={[styles.thumbnail, { backgroundColor: colors.surfaceMuted }]}
              />
            ) : null}
            <View style={styles.name}>
              <Text style={{ color: colors.text }}>
                {item.quantity} × {item.product_title || item.title}
              </Text>
              {variant ? <Text style={{ color: colors.text }}>{variant}</Text> : null}
              {discount ? (
                <Text style={[styles.discount, { color: colors.error }]}>{discount.note}</Text>
              ) : null}
            </View>
            {discount ? (
              <PriceNow
                price={formatPrice(lineAmount(item), currency)}
                previousPrice={formatPrice(discount.before, currency)}
                style={styles.amount}
              />
            ) : (
              <Text style={[styles.amount, { color: colors.text }]}>
                {formatPrice(lineAmount(item), currency)}
              </Text>
            )}
          </View>
        );
      })}
      {compact && items.length > 1 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((value) => !value)}
          style={styles.more}
        >
          <Text style={{ color: colors.tint, fontWeight: "600" }}>
            {expanded ? "Ver menos productos" : `Ver los ${items.length} productos`}
          </Text>
        </Pressable>
      ) : null}
      <View style={[styles.divider, { backgroundColor: colors.border }]} />
      <KeyValueRow label="Subtotal" value={formatPrice(amounts.subtotal, currency)} />
      {(cart.discount_total ?? 0) > 0 ? (
        <KeyValueRow
          label="Descuento"
          value={`-${formatPrice(cart.discount_total ?? 0, currency)}`}
        />
      ) : null}
      <KeyValueRow
        label="Envío"
        value={
          amounts.shipping === undefined
            ? "Por confirmar"
            : amounts.shipping === 0
              ? "Gratis"
              : formatPrice(amounts.shipping, currency)
        }
      />
      {amounts.total === undefined ? null : (
        <PurchaseTotal value={formatPrice(amounts.total, currency)} />
      )}
      {amounts.total !== undefined && cup ? (
        <Text style={[styles.cup, { color: colors.icon }]}>{cup} · referencia</Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, gap: 8 },
  wide: { width: 340 },
  compact: { marginBottom: 12, padding: 12 },
  title: { fontSize: 18, fontWeight: "700" },
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  name: { flex: 1, minWidth: 0 },
  discount: { fontSize: 13, fontWeight: "600" },
  thumbnail: { width: 36, height: 36, borderRadius: 6 },
  amount: { maxWidth: "35%", textAlign: "right", fontWeight: "600", fontVariant: ["tabular-nums"] },
  more: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  cup: { fontSize: 12, textAlign: "right" },
  divider: { height: StyleSheet.hairlineWidth },
});

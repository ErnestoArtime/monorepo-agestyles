import type { HttpTypes } from "@medusajs/types";
import { Card, KeyValueRow } from "@agestyles/ui-native";
import { StyleSheet, Text, View } from "react-native";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import { formatPrice, lineAmount } from "../../lib/format-price";

/** The order at a glance beside the checkout steps on wide screens. */
export function CheckoutSummary({ cart }: { cart: HttpTypes.StoreCart }) {
  const colors = Colors[useColorScheme() ?? "light"];
  const currency = cart.currency_code;
  return (
    <Card style={styles.card}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        Tu pedido
      </Text>
      {(cart.items ?? []).map((item) => (
        <View key={item.id} style={styles.line}>
          <Text style={[styles.name, { color: colors.text }]} numberOfLines={2}>
            {item.quantity} × {item.product_title || item.title}
          </Text>
          <Text style={{ color: colors.text }}>
            {formatPrice(lineAmount(item, "total"), currency)}
          </Text>
        </View>
      ))}
      <View style={[styles.divider, { backgroundColor: colors.border }]} />
      <KeyValueRow
        label="Subtotal"
        value={formatPrice(cart.item_subtotal ?? cart.item_total ?? 0, currency)}
      />
      {(cart.discount_total ?? 0) > 0 ? (
        <KeyValueRow
          label="Descuento"
          value={`-${formatPrice(cart.discount_total ?? 0, currency)}`}
        />
      ) : null}
      <KeyValueRow label="Envío" value={formatPrice(cart.shipping_total ?? 0, currency)} />
      <KeyValueRow label="Total" value={formatPrice(cart.total ?? 0, currency)} emphasis />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { width: 340, padding: 18, gap: 10 },
  title: { fontSize: 18, fontWeight: "700" },
  line: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  name: { flex: 1, fontSize: 14 },
  divider: { height: StyleSheet.hairlineWidth },
});

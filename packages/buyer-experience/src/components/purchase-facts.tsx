import {
  payingLine,
  receivingLine,
  type ProductPageStore,
} from "@agestyles/api-client/product-page";
import { Icon, type IconName } from "@agestyles/icons";
import { useUiTheme } from "@agestyles/ui-native";
import { StyleSheet, Text, View } from "react-native";
import { useCurrency } from "../hooks/use-currency";
import { formatPrice } from "../lib/format-price";

/** How a store delivers and is paid, before buying (AG-256). */
export function PurchaseFacts({ store }: { store: ProductPageStore }) {
  const { color } = useUiTheme();
  const money = useCurrency();
  const receiving = receivingLine(store);
  const price = store.delivery_price;
  const cost = !store.delivery
    ? null
    : price === null
      ? "El coste de la entrega depende de tu dirección. Lo ves antes de confirmar."
      : price === 0
        ? "Entrega gratis."
        : `Entrega: ${money.lines(price, store.seller_id)?.primary ?? formatPrice(price, "usd")}.`;
  const row = (icon: IconName, title: string, details: (string | null)[]) => (
    <View style={styles.row}>
      <Icon name={icon} size={18} color={color.muted} />
      <View style={styles.text}>
        <Text style={[styles.title, { color: color.text }]}>{title}</Text>
        {details.map((line) =>
          line ? (
            <Text key={line} style={[styles.detail, { color: color.muted }]}>
              {line}
            </Text>
          ) : null,
        )}
      </View>
    </View>
  );
  return (
    <View style={styles.facts}>
      {receiving
        ? row("truck", receiving, [cost, store.delivery_note, store.pickup_note ?? null])
        : null}
      {row("creditCard", payingLine(store), [])}
    </View>
  );
}

const styles = StyleSheet.create({
  facts: { gap: 12 },
  row: { flexDirection: "row", gap: 10 },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  detail: { fontSize: 14, lineHeight: 20 },
});

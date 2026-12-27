import { Icon } from "@agestyles/icons";
import type { BuyerOrderGroup } from "@agestyles/api-client/buyer-orders";
import { Card, StatusBadge, useUiTheme } from "@agestyles/ui-native";
import { router } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { buyerPath } from "../../config";
import { formatPrice } from "../../lib/format-price";
import { activeTotal, orderNumbers } from "../../lib/order-groups";
import { groupStatusView } from "../../lib/order-status";

export function formatDate(value: string) {
  return new Intl.DateTimeFormat("es", { dateStyle: "medium" }).format(new Date(value));
}

/** Order card (reference POS style): number, date, stores, total and a status badge. */
export function OrderGroupRow({ group }: { group: BuyerOrderGroup }) {
  const { color } = useUiTheme();
  const currency = group.orders[0]?.currency_code;
  const status = groupStatusView(
    group.orders.map((order) =>
      order.status === "canceled" ? "canceled" : order.fulfillment_status,
    ),
  );
  return (
    <Card
      accessibilityLabel={`${orderNumbers(group.orders)}, ${status.label}, ${formatPrice(activeTotal(group), currency)}`}
      onPress={() =>
        router.push({
          pathname: buyerPath("/(drawer)/(tabs)/account/orders/[id]"),
          params: { id: group.id },
        })
      }
    >
      <View style={styles.rowHeading}>
        <Text style={[styles.orderName, { color: color.text }]}>{orderNumbers(group.orders)}</Text>
        <StatusBadge label={status.label} tone={status.tone} icon={status.icon} />
      </View>
      <View style={styles.rowLine}>
        <Icon name="store" size={16} color={color.muted} />
        <Text style={{ color: color.text, flexShrink: 1 }} numberOfLines={2}>
          {group.orders
            .map(
              (order) =>
                (order.seller?.name ?? "Tienda") +
                (order.status === "canceled" && group.orders.length > 1 ? " (cancelado)" : ""),
            )
            .join(" · ")}
        </Text>
      </View>
      <View style={[styles.rowHeading, styles.footer, { borderColor: color.border }]}>
        <Text style={{ color: color.muted, fontSize: 13 }}>{formatDate(group.created_at)}</Text>
        <View style={styles.rowLine}>
          <Text style={[styles.total, { color: color.text }]}>
            {formatPrice(activeTotal(group), currency)}
          </Text>
          <Icon name="chevronRight" color={color.action} size={16} />
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  rowLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  footer: { paddingTop: 9, borderTopWidth: StyleSheet.hairlineWidth },
  rowHeading: {
    flexWrap: "wrap",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 6,
  },
  orderName: { fontSize: 17, fontWeight: "700", flexShrink: 1 },
  total: { fontSize: 17, fontWeight: "700" },
});

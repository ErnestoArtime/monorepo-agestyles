import { Card, Reveal, StatusBadge } from "@agestyles/ui-native";
import { StyleSheet, Text, View } from "react-native";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { money, shortDate } from "../lib/admin";
import {
  buyerName,
  itemsLine,
  orderDeliveryStatus,
  orderPaymentStatus,
  orderTitle,
  type BusinessOrder,
} from "../lib/order-details";
import { ResponsiveManagementList, type TableColumn } from "./management-list";

export function OrderDirectory({
  caption,
  orders,
  onOpen,
}: {
  caption: string;
  orders: BusinessOrder[];
  onOpen: (order: BusinessOrder) => void;
}) {
  const theme = useBusinessTheme();
  const columns: TableColumn<BusinessOrder>[] = [
    {
      id: "order",
      label: "Pedido",
      width: "20%",
      render: (order) => (
        <>
          {orderTitle(order)}
          {order.seller?.name || order.created_at ? (
            <span className="ag-cell-detail">
              {[order.seller?.name, shortDate(order.created_at)].filter(Boolean).join(" · ")}
            </span>
          ) : null}
        </>
      ),
    },
    {
      id: "buyer",
      label: "Comprador",
      width: "26%",
      render: (order) => (
        <>
          {buyerName(order) ?? order.email ?? "—"}
          {itemsLine(order) ? <span className="ag-cell-detail">{itemsLine(order)}</span> : null}
        </>
      ),
    },
    {
      id: "total",
      label: "Importe",
      width: "13%",
      render: (order) => (order.total == null ? "—" : money(order.total, order.currency_code)),
    },
    {
      id: "payment",
      label: "Pago",
      width: "14%",
      render: (order) => (
        <div className="ag-cell-badge">
          <StatusBadge {...orderPaymentStatus(order.payment_status, order.proof, order.status)} />
        </div>
      ),
    },
    {
      id: "delivery",
      label: "Entrega",
      width: "16%",
      render: (order) => (
        <div className="ag-cell-badge">
          <StatusBadge {...orderDeliveryStatus(order)} />
        </div>
      ),
    },
  ];
  return (
    <ResponsiveManagementList
      caption={caption}
      rows={orders}
      columns={columns}
      rowKey={(order) => order.id}
      actionLabel={(order) => `Ver ${orderTitle(order)}`}
      onOpen={onOpen}
      renderCompact={() => (
        <View style={styles.list}>
          {orders.map((order, index) => {
            const delivery = orderDeliveryStatus(order);
            const payment = orderPaymentStatus(order.payment_status, order.proof, order.status);
            return (
              <Reveal key={order.id} id={`order-${order.id}`} index={index}>
                <Card onPress={() => onOpen(order)} accessibilityLabel={`Ver ${orderTitle(order)}`}>
                  <View style={styles.line}>
                    <Text style={[styles.title, { color: theme.text }]}>{orderTitle(order)}</Text>
                    {order.total != null ? (
                      <Text style={{ color: theme.text }}>
                        {money(order.total, order.currency_code)}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={{ color: theme.muted }}>
                    {[
                      order.seller?.name,
                      buyerName(order) ?? order.email,
                      shortDate(order.created_at),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                  {itemsLine(order) ? (
                    <Text numberOfLines={1} style={[styles.items, { color: theme.text }]}>
                      {itemsLine(order)}
                    </Text>
                  ) : null}
                  <View style={styles.badges}>
                    <StatusBadge label={`Pago: ${payment.label}`} tone={payment.tone} />
                    <StatusBadge label={delivery.label} tone={delivery.tone} />
                  </View>
                </Card>
              </Reveal>
            );
          })}
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  list: { padding: 8, gap: 8 },
  line: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  title: { fontSize: 16, fontWeight: "700" },
  items: { marginTop: 4 },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
});

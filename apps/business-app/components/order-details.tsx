import type { ReactNode } from "react";
import { normalizeWhatsAppPhone } from "@agestyles/api-client/whatsapp";
import { Button, StatusBadge, useToast } from "@agestyles/ui-native";
import { Linking, StyleSheet, Text, View } from "react-native";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { money, ORDER_STATUS, shortDate } from "../lib/admin";
import {
  collectionLabel,
  deliveryLines,
  isPickup,
  orderTitle,
  orderDeliveryStatus,
  orderPaymentStatus,
  type BusinessOrder,
} from "../lib/order-details";
import { Row, Section } from "./operation-list";
import { variantLabel } from "../lib/variants";

export function OrderDetails({
  order,
  storeName = order.seller?.name,
  children,
}: {
  order: BusinessOrder;
  storeName?: string;
  children?: ReactNode;
}) {
  const theme = useBusinessTheme();
  const delivery = orderDeliveryStatus(order);
  const payment = orderPaymentStatus(order.payment_status, order.proof, order.status);
  const pickup = isPickup(order);
  const toast = useToast();
  const whatsapp = normalizeWhatsAppPhone(order.shipping_address?.phone);
  const open = (url: string) =>
    void Linking.openURL(url).catch(() =>
      toast.show("No se pudo abrir la aplicación. El teléfono está en esta misma ficha.", "error"),
    );
  const address = order.shipping_address;
  const name = [address?.first_name, address?.last_name].filter(Boolean).join(" ");
  const addressText = [
    address?.address_1,
    address?.address_2,
    address?.city,
    address?.province,
    address?.postal_code,
  ]
    .filter(Boolean)
    .join(", ");
  const lines = new Map(
    (order.status === "canceled" ? [] : deliveryLines(order)).map((line) => [line.id, line]),
  );
  const events = (order.fulfillments ?? [])
    .flatMap((fulfillment, index) =>
      [
        [fulfillment.created_at, "Preparación iniciada"],
        [fulfillment.packed_at, pickup ? "Preparado" : "Listo para envío"],
        [fulfillment.shipped_at, pickup ? "Listo para recoger" : "Despachado"],
        [fulfillment.delivered_at, "Entregado"],
        [fulfillment.canceled_at, "Cancelado"],
      ].flatMap(([date, label]) =>
        date && label ? [{ date, label, index, id: fulfillment.id }] : [],
      ),
    )
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  const totals = [
    // Medusa's `subtotal` already includes the delivery, which has its own line.
    [
      "Subtotal",
      order.subtotal == null ? null : Number(order.subtotal) - Number(order.shipping_total ?? 0),
    ],
    ["Descuentos", Number(order.discount_total) > 0 ? -Number(order.discount_total) : null],
    ["Envío", order.shipping_total],
    ["Total", order.total],
  ] as const;

  return (
    <View style={styles.body}>
      {storeName || order.created_at ? (
        <Text style={{ color: theme.muted }}>
          {[storeName, shortDate(order.created_at)].filter(Boolean).join(" · ")}
        </Text>
      ) : null}
      <View style={styles.statuses}>
        {[
          {
            title: "Pedido",
            label: ORDER_STATUS[order.status ?? ""] ?? "Sin información",
            tone: "neutral" as const,
          },
          { title: "Pago", ...payment },
          { title: "Entrega", ...delivery },
        ].map(({ title, label, tone }) => (
          <View key={title} style={styles.status}>
            <Text style={{ color: theme.muted }}>{title}</Text>
            <StatusBadge label={label} tone={tone} />
          </View>
        ))}
      </View>
      <Section title="Artículos">
        {order.items?.length ? (
          order.items.map((item) => {
            const line = lines.get(item.id);
            const detail = [
              variantLabel(item.variant_title),
              `${item.quantity} ${Number(item.quantity) === 1 ? "unidad" : "unidades"}`,
              line &&
                `${line.covered} ${line.covered === 1 ? "entregada" : "entregadas"} · ${line.remaining} ${line.remaining === 1 ? "pendiente" : "pendientes"}`,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <Row
                key={item.id}
                title={item.title ?? "Artículo"}
                detail={detail}
                trailing={
                  item.total != null
                    ? money(item.total, order.currency_code)
                    : item.unit_price != null
                      ? `${money(item.unit_price, order.currency_code)} por unidad`
                      : undefined
                }
              />
            );
          })
        ) : (
          <Row title="Sin información de artículos" />
        )}
      </Section>
      <Section title="Comprador y entrega">
        <Row
          title={name || order.email || "Comprador sin identificar"}
          detail={[name && order.email, address?.phone].filter(Boolean).join(" · ") || undefined}
        />
        {order.shipping_methods?.map((method) => (
          <Row key={method.id} title={method.name ?? "Método de entrega"} />
        ))}
        {addressText && !pickup ? <Row title="Dirección de entrega" detail={addressText} /> : null}
        {address?.phone ? (
          <View style={styles.contact}>
            <Button
              title="Llamar"
              icon="phone"
              variant="secondary"
              style={styles.grow}
              onPress={() => open(`tel:${address.phone!.replace(/[^+\d]/g, "")}`)}
            />
            {whatsapp ? (
              <Button
                title="WhatsApp"
                icon="send"
                variant="secondary"
                style={styles.grow}
                onPress={() =>
                  open(
                    `https://wa.me/${whatsapp}?text=${encodeURIComponent(
                      `Hola${address.first_name ? `, ${address.first_name}` : ""}. Te escribo de ${storeName ?? "la tienda"} por tu ${orderTitle(order).toLowerCase()}.`,
                    )}`,
                  )
                }
              />
            ) : null}
          </View>
        ) : null}
      </Section>
      <Section title="Importes del pedido">
        {totals.map(([label, amount]) =>
          amount != null ? (
            <Row key={label} title={label} trailing={money(amount, order.currency_code)} />
          ) : null,
        )}
        {order.collected ? (
          <Row title="Cobro" detail={collectionLabel(order.collected, shortDate)} />
        ) : null}
        {totals.every(([, amount]) => amount == null) ? (
          <Row title="Sin información de importes" />
        ) : null}
      </Section>
      {children}
      {events.length ? (
        <Section title="Seguimiento de entrega">
          {events.map(({ date, label, id, index }) => (
            <Row
              key={`${id}-${label}`}
              title={label}
              detail={pickup ? shortDate(date) : `Envío ${index + 1} · ${shortDate(date)}`}
            />
          ))}
        </Section>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 4 },
  statuses: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
  status: { gap: 5, alignItems: "flex-start" },
  contact: { flexDirection: "row", gap: 10, padding: 14 },
  grow: { flex: 1 },
});

import { activeTotal, type BuyerOrderGroupDetail } from "@agestyles/api-client/buyer-orders";
import { formatPrice, lineAmount } from "./format-price";

/** The purchase as a message (AG-255): what was bought, in which store and for how much. */
export function orderSummaryText(group: BuyerOrderGroupDetail): string {
  const currency = group.orders[0]?.currency_code;
  const date = new Date(group.created_at);
  return [
    `Compra en AgeStyles${
      Number.isFinite(date.getTime())
        ? ` · ${new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeZone: "America/Havana" }).format(date)}`
        : ""
    }`,
    ...group.orders.map((order) =>
      [
        "",
        `${order.seller?.name ?? "Tienda"} · Pedido #${order.display_id}`,
        ...order.items.map((item) => {
          const variant =
            item.variant_title && !/^default/i.test(item.variant_title)
              ? ` (${item.variant_title})`
              : "";
          return `${item.quantity} × ${item.title}${variant} · ${formatPrice(lineAmount(item, "total"), order.currency_code)}`;
        }),
        order.status === "canceled"
          ? "Pedido cancelado"
          : [
              Number(order.shipping_total) > 0
                ? `Entrega: ${formatPrice(Number(order.shipping_total), order.currency_code)}. `
                : "",
              `Total de la tienda: ${formatPrice(Number(order.total), order.currency_code)}`,
            ].join(""),
      ].join("\n"),
    ),
    ...(group.orders.length > 1 && group.orders.every((order) => order.currency_code === currency)
      ? ["", `Total: ${formatPrice(activeTotal(group), currency)}`]
      : []),
    "",
    "No es factura ni comprobante de pago.",
  ].join("\n");
}

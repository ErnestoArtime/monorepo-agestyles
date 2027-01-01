import {
  activeTotal,
  orderAmounts,
  type BuyerOrderGroupDetail,
} from "@agestyles/api-client/buyer-orders";
import { formatPrice } from "./format-price";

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
    ...group.orders.map((order) => {
      const { lines, shipping, discount, adjustment, total } = orderAmounts(order);
      const price = (value: number) => formatPrice(value, order.currency_code);
      return [
        "",
        `${order.seller?.name ?? "Tienda"} · Pedido #${order.display_id}`,
        ...lines.map(({ item, amount }) => {
          const variant =
            item.variant_title && !/^default/i.test(item.variant_title)
              ? ` (${item.variant_title})`
              : "";
          return `${item.quantity} × ${item.title}${variant} · ${price(amount)}`;
        }),
        order.status === "canceled"
          ? "Pedido cancelado"
          : [
              ...(shipping ? [`Entrega: ${price(shipping)}`] : []),
              ...(discount ? [`Descuento: ${price(-discount)}`] : []),
              ...(adjustment ? [`Ajuste: ${price(adjustment)}`] : []),
              `Total de la tienda: ${price(total)}`,
            ].join("\n"),
      ].join("\n");
    }),
    ...(group.orders.length > 1 && group.orders.every((order) => order.currency_code === currency)
      ? ["", `Total: ${formatPrice(activeTotal(group), currency)}`]
      : []),
    "",
    "No es factura ni comprobante de pago.",
  ].join("\n");
}

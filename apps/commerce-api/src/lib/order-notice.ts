import type { MedusaContainer } from "@medusajs/framework/types";
import { Modules } from "@medusajs/framework/utils";
import { CANCELLATION_KEY } from "./order-cancel";
import { orderSellerId, sellerName } from "./notifications";

type OrderRow = {
  display_id?: number | string | null;
  total?: number | string | null;
  currency_code?: string | null;
  customer_id?: string | null;
  metadata?: Record<string, unknown> | null;
  shipping_address?: { first_name?: string | null; last_name?: string | null } | null;
};

/** What a notice about an order says of it: number, buyer and amount (AG-251). */
export async function orderNotice(scope: Pick<MedusaContainer, "resolve">, orderId: string) {
  const [sellerId, order] = await Promise.all([
    orderSellerId(scope, orderId),
    // `total` is calculated by the order module; the query graph alone does not have it.
    (
      scope.resolve(Modules.ORDER) as unknown as {
        retrieveOrder(id: string, config: object): Promise<OrderRow>;
      }
    ).retrieveOrder(orderId, {
      select: ["id", "display_id", "total", "currency_code", "customer_id", "metadata"],
      relations: ["shipping_address"],
    }),
  ]);
  const cancellation = order.metadata?.[CANCELLATION_KEY] as { reason?: string } | undefined;
  return {
    sellerId,
    customerId: order.customer_id ?? null,
    cancelReason: cancellation?.reason ?? null,
    params: {
      store: sellerId ? await sellerName(scope, sellerId) : null,
      order_id: orderId,
      number: order.display_id ?? null,
      buyer:
        [order.shipping_address?.first_name, order.shipping_address?.last_name]
          .filter(Boolean)
          .join(" ")
          .slice(0, 60) || null,
      total: order.total == null ? null : Number(order.total),
      currency: order.currency_code ?? null,
    },
  };
}

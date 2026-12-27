import type { OrderTracking } from "@agestyles/domain/tracking";
import type { StoreClient } from "./transport";

export type { OrderTracking } from "@agestyles/domain/tracking";

/** How far each of the given orders of the signed-in buyer is, in one request (AG-200). */
export async function listOrderStatuses(client: StoreClient, orderIds: string[]) {
  if (!orderIds.length) return new Map<string, string>();
  const { orders } = await client.fetch<{ orders: { id: string; status: string }[] }>(
    "/store/agestyles/order-status",
    { query: { ids: orderIds.join(",") } },
  );
  return new Map(orders.map(({ id, status }) => [id, status]));
}

/** Reads line-level fulfillment and tracking for an authenticated buyer order. */
export function getOrderTracking(client: StoreClient, orderId: string) {
  return client.fetch<{ tracking: OrderTracking }>(
    `/store/orders/${encodeURIComponent(orderId)}/tracking`,
  );
}

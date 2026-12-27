import type { OrderTracking } from "@agestyles/domain/tracking";
import type { StoreClient } from "./transport";

export type { OrderTracking } from "@agestyles/domain/tracking";

/** How far each of the given orders of the signed-in buyer is, a hundred at a time (AG-200). */
export async function listOrderStatuses(client: StoreClient, orderIds: string[]) {
  const statuses = new Map<string, string>();
  for (let from = 0; from < orderIds.length; from += 100) {
    const { orders } = await client.fetch<{ orders: { id: string; status: string }[] }>(
      "/store/agestyles/order-status",
      { query: { ids: orderIds.slice(from, from + 100).join(",") } },
    );
    for (const { id, status } of orders) statuses.set(id, status);
  }
  return statuses;
}

/** Reads line-level fulfillment and tracking for an authenticated buyer order. */
export function getOrderTracking(client: StoreClient, orderId: string) {
  return client.fetch<{ tracking: OrderTracking; pickup?: boolean }>(
    `/store/orders/${encodeURIComponent(orderId)}/tracking`,
  );
}

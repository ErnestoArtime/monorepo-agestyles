import type { StoreClient } from "./transport";
import type { BuyerOrderGroup, BuyerOrderGroupDetail } from "@agestyles/domain/buyer-orders";

export type { BuyerOrderGroup, BuyerOrderGroupDetail } from "@agestyles/domain/buyer-orders";

/**
 * Mercur aggregates stored summaries for the group. Medusa recalculates each order's
 * total with returns and discounts already applied, as shown in the store breakdown.
 */
export function activeTotal(group: Pick<BuyerOrderGroup, "orders" | "total">) {
  if (!group.orders.length) return group.total;
  return group.orders.reduce(
    (sum, order) => (order.status === "canceled" ? sum : sum + Number(order.total)),
    0,
  );
}

type BuyerOrderGroupList = {
  order_groups: BuyerOrderGroup[];
  count: number;
  limit: number;
  offset: number;
};

const summaryFields = [
  "id",
  "display_id",
  "created_at",
  "seller_count",
  "total",
  "orders.id",
  "orders.display_id",
  "orders.currency_code",
  "orders.status",
  "orders.fulfillment_status",
  "orders.payment_status",
  "orders.total",
  "orders.seller.id",
  "orders.seller.name",
].join(",");

const detailFields = [
  summaryFields,
  "orders.items.id",
  "orders.items.title",
  "orders.items.quantity",
  "orders.items.total",
  "orders.items.variant_title",
  "orders.items.thumbnail",
  "orders.shipping_total",
  "orders.item_total",
  // Whole on purpose: the API drops the address when its fields are asked for one by one.
  "*orders.shipping_address",
].join(",");

// Pass the authenticated customer's Store client. Mercur scopes these reads to that customer.
export function listBuyerOrderGroups(client: StoreClient, { offset = 0, limit = 20 } = {}) {
  return client.fetch<BuyerOrderGroupList>("/store/order-groups", {
    query: { offset, limit, order: "-created_at", fields: summaryFields },
  });
}

/** The purchase that contains an order: notices name the order, and screens open purchases. */
export async function findOrderGroupId(client: StoreClient, orderId: string) {
  const limit = 50;
  for (let offset = 0; offset < 500; offset += limit) {
    const { order_groups, count } = await client.fetch<BuyerOrderGroupList>("/store/order-groups", {
      query: { offset, limit, order: "-created_at", fields: "id,orders.id" },
    });
    const group = order_groups.find(({ orders }) => orders.some(({ id }) => id === orderId));
    if (group) return group.id;
    if (offset + limit >= count) break;
  }
  return null;
}

export function getBuyerOrderGroup(client: StoreClient, groupId: string) {
  return client.fetch<{ order_group: BuyerOrderGroupDetail }>(
    `/store/order-groups/${encodeURIComponent(groupId)}`,
    { query: { fields: detailFields } },
  );
}

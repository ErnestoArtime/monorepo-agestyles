import type { StoreClient } from "./transport";
import type { BuyerOrderGroup, BuyerOrderGroupDetail } from "@agestyles/domain/buyer-orders";

export type { BuyerOrderGroup, BuyerOrderGroupDetail } from "@agestyles/domain/buyer-orders";

const cents = (value: number) => Math.round(value * 100) / 100;

/**
 * What makes the total of one store's order, so that it adds up wherever it is shown: the lines
 * at what they cost, the delivery and, apart, the discount. Medusa's `total` of a line already has
 * the discount taken off, which left lines at 0 without saying why (AG-304).
 */
export function orderAmounts(order: BuyerOrderGroupDetail["orders"][number]) {
  const lines = order.items.map((item) => ({
    item,
    amount: cents(Math.max(Number(item.original_total ?? 0) || 0, Number(item.total) || 0)),
  }));
  const paid = order.items.reduce((sum, { total }) => sum + (Number(total) || 0), 0);
  const subtotal = cents(lines.reduce((sum, { amount }) => sum + amount, 0));
  const shipping = cents(Number(order.shipping_total) || 0);
  const total = cents(Number(order.total) || 0);
  return {
    lines,
    subtotal,
    shipping,
    discount: cents(subtotal - paid),
    /** Credits and corrections of the order that are not of a line: rarely anything. */
    adjustment: cents(total - paid - shipping),
    total,
  };
}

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
  "orders.items.original_total",
  "orders.items.variant_title",
  "orders.items.thumbnail",
  "orders.shipping_total",
  "orders.item_total",
  // Whole on purpose: the API drops the address when its fields are asked for one by one.
  "*orders.shipping_address",
].join(",");

/** The stores' orders always in the order of their numbers: «#9 y #10», not as they come. */
function byNumber<T extends Pick<BuyerOrderGroup, "orders">>(group: T): T {
  return { ...group, orders: [...group.orders].sort((a, b) => a.display_id - b.display_id) };
}

// Pass the authenticated customer's Store client. Mercur scopes these reads to that customer.
export async function listBuyerOrderGroups(client: StoreClient, { offset = 0, limit = 20 } = {}) {
  const page = await client.fetch<BuyerOrderGroupList>("/store/order-groups", {
    query: { offset, limit, order: "-created_at", fields: summaryFields },
  });
  return { ...page, order_groups: page.order_groups.map(byNumber) };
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

export async function getBuyerOrderGroup(client: StoreClient, groupId: string) {
  const { order_group } = await client.fetch<{ order_group: BuyerOrderGroupDetail }>(
    `/store/order-groups/${encodeURIComponent(groupId)}`,
    { query: { fields: detailFields } },
  );
  return { order_group: order_group && byNumber(order_group) };
}

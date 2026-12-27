import { listBuyerOrderGroups, type BuyerOrderGroup } from "@agestyles/api-client/buyer-orders";
import { listOrderStatuses } from "@agestyles/api-client/order-tracking";
import { sdk } from "../config";

/** The buyer's purchases with how far each order is; without that answer they are listed anyway. */
export async function loadOrderGroups(page?: { offset?: number; limit?: number }) {
  const { order_groups } = await listBuyerOrderGroups(sdk.client, page);
  const statuses = await listOrderStatuses(
    sdk.client,
    order_groups.flatMap(({ orders }) => orders.map(({ id }) => id)),
  ).catch(() => new Map<string, string>());
  return order_groups.map<BuyerOrderGroup>((group) => ({
    ...group,
    orders: group.orders.map((order) => ({
      ...order,
      fulfillment_status: statuses.get(order.id) ?? order.fulfillment_status,
    })),
  }));
}

export { activeTotal } from "@agestyles/api-client/buyer-orders";

/** «Pedido #4» or «Pedidos #5 y #6»: the numbers the stores know, not the purchase's own. */
export function orderNumbers(orders: { display_id: number }[]) {
  const numbers = orders.map(({ display_id }) => `#${display_id}`);
  return numbers.length === 1
    ? `Pedido ${numbers[0]}`
    : `Pedidos ${numbers.slice(0, -1).join(", ")} y ${numbers.at(-1)}`;
}

import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";
import { notifySellerMembers, withNotificationRetries } from "../lib/notifications";
import { orderNotice } from "../lib/order-notice";

/** Mercur emits `order.placed` once per child order, so each store hears only about its own. */
async function notifyOrderPlaced({ event, container }: SubscriberArgs<{ id: string }>) {
  const { sellerId, params } = await orderNotice(container, event.data.id);
  if (!sellerId) return;
  await notifySellerMembers(container, {
    event_code: "seller_order_placed",
    seller_id: sellerId,
    params,
    key: ["order.placed", event.data.id],
  });
}

export default withNotificationRetries("notify-order-placed", notifyOrderPlaced);

export const config: SubscriberConfig = {
  event: "order.placed",
  context: { subscriberId: "agestyles-notify-order-placed" },
};

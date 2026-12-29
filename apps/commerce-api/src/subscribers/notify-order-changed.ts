import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";
import { AGESTYLES_EVENTS, notifyCustomer, withNotificationRetries } from "../lib/notifications";
import { orderNotice } from "../lib/order-notice";

type ChangeEvent = { order_id: string; summary: string; total?: boolean; at: number };

/** The buyer hears what the store changed in their order and how much it is now (AG-251). */
async function notifyOrderChanged({ event, container }: SubscriberArgs<ChangeEvent>) {
  const { order_id: orderId, summary, total, at } = event.data;
  const { customerId, params } = await orderNotice(container, orderId);
  if (!customerId) return;
  await notifyCustomer(container, {
    event_code: "order_changed",
    customer_id: customerId,
    params: { ...params, summary, with_total: total ? 1 : null },
    key: [AGESTYLES_EVENTS.ORDER_CHANGED, orderId, String(at)],
  });
}

export default withNotificationRetries("notify-order-changed", notifyOrderChanged);

export const config: SubscriberConfig = {
  event: AGESTYLES_EVENTS.ORDER_CHANGED,
  context: { subscriberId: "agestyles-notify-order-changed" },
};

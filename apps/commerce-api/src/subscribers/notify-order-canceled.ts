import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";
import { notifyCustomer, notifySellerMembers, withNotificationRetries } from "../lib/notifications";
import { orderNotice } from "../lib/order-notice";

/** The buyer and the store (so it does not prepare it) hear about a cancelled order, and why. */
async function notifyOrderCanceled({ event, container }: SubscriberArgs<{ id: string }>) {
  const { sellerId, customerId, cancelReason, params } = await orderNotice(
    container,
    event.data.id,
  );
  const said = { ...params, reason: cancelReason };
  if (sellerId) {
    await notifySellerMembers(container, {
      event_code: "seller_order_canceled",
      seller_id: sellerId,
      params: said,
      key: ["order.canceled", event.data.id, "seller"],
    });
  }
  if (!customerId) return;
  await notifyCustomer(container, {
    event_code: "order_canceled",
    customer_id: customerId,
    params: said,
    key: ["order.canceled", event.data.id],
  });
}

export default withNotificationRetries("notify-order-canceled", notifyOrderCanceled);

export const config: SubscriberConfig = {
  event: "order.canceled",
  context: { subscriberId: "agestyles-notify-order-canceled" },
};

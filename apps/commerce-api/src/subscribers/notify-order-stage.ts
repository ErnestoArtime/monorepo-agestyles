import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";
import type { EventCode } from "@agestyles/notifications";
import {
  AGESTYLES_EVENTS,
  notifyCustomer,
  orderCustomerId,
  orderSellerId,
  sellerName,
  withNotificationRetries,
} from "../lib/notifications";
import { customerTracking } from "../lib/order-tracking";

const STAGES: Record<string, EventCode> = {
  start: "order_preparing",
  ready: "order_ready",
  dispatch: "order_dispatched",
  deliver: "order_delivered",
  back: "order_stage_corrected",
};

type StageEvent = {
  order_id: string;
  fulfillment_id: string;
  action: string;
  to?: string;
  at?: number;
};

/**
 * The fulfillments route (AG-04) emits one event per stage change. Medusa has no
 * event for «listo» and emits separate ones for the rest, so this single event keeps
 * the four stages uniform and avoids duplicates.
 */
async function notifyOrderStage({ event, container }: SubscriberArgs<StageEvent>) {
  const code = STAGES[event.data.action];
  if (!code) return;
  const customerId = await orderCustomerId(container, event.data.order_id);
  if (!customerId) return;
  const sellerId = await orderSellerId(container, event.data.order_id);
  // An order may arrive in several parcels: only when it is complete does the notice invite to
  // review it, and then it is keyed by the order, so there is never a second invitation (AG-224).
  const [order] =
    code === "order_delivered"
      ? await customerTracking(container, customerId, event.data.order_id)
      : [];
  const complete = order?.tracking.status === "delivered";
  await notifyCustomer(container, {
    event_code: code,
    customer_id: customerId,
    params: {
      store: sellerId ? await sellerName(container, sellerId) : null,
      order_id: event.data.order_id,
      ...(complete ? { review: 1 } : {}),
      stage: event.data.to,
    },
    key: [
      AGESTYLES_EVENTS.ORDER_STAGE,
      complete ? event.data.order_id : event.data.fulfillment_id,
      event.data.action,
      // A stage undone and done again is told again (AG-251); a complete order invites once.
      ...(event.data.at && !complete ? [String(event.data.at)] : []),
    ],
  });
}

export default withNotificationRetries("notify-order-stage", notifyOrderStage);

export const config: SubscriberConfig = {
  event: AGESTYLES_EVENTS.ORDER_STAGE,
  context: { subscriberId: "agestyles-notify-order-stage" },
};

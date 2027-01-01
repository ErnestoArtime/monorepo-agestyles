import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";
import type { EventCode } from "@agestyles/notifications";
import { AGESTYLES_EVENTS, notifyCustomer, withNotificationRetries } from "../lib/notifications";
import { orderNotice } from "../lib/order-notice";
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
  const { customerId, params } = await orderNotice(container, event.data.order_id);
  if (!customerId) return;
  // An order may arrive in several parcels: only when it is complete does the notice invite to
  // review it, and then it is keyed by the order, so there is never a second invitation (AG-224).
  const [order] =
    code === "order_delivered" || code === "order_dispatched"
      ? await customerTracking(container, customerId, event.data.order_id)
      : [];
  const complete = code === "order_delivered" && order?.tracking.status === "delivered";
  await notifyCustomer(container, {
    event_code: code,
    customer_id: customerId,
    params: {
      ...params,
      ...(complete ? { review: 1 } : {}),
      ...(order?.pickup ? { pickup: 1 } : {}),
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

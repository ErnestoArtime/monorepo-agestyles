import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";
import type { ManualPaymentsService } from "@agestyles/manual-payments";
import {
  AGESTYLES_EVENTS,
  notifyAdmins,
  notifyCustomer,
  notifySellerMembers,
  withNotificationRetries,
} from "../lib/notifications";
import { orderNotice } from "../lib/order-notice";

type PaymentEvent = {
  payment_id: string;
  order_id: string;
  by_store?: boolean;
};

const CODES = {
  [AGESTYLES_EVENTS.PAYMENT_VERIFIED]: ["seller_payment_verified", "payment_verified"],
  [AGESTYLES_EVENTS.PAYMENT_REJECTED]: ["seller_payment_rejected", "payment_rejected"],
  [AGESTYLES_EVENTS.PAYMENT_VOIDED]: ["seller_payment_voided", "payment_voided"],
} as const;

/**
 * Proof submitted → the store checks whether the money arrived and the administration is told
 * too; verified, rejected or voided → the buyer and the store are told (AG-19, AG-40, AG-251).
 * The order decides both audiences, so a store never hears about another store's order.
 */
async function notifyManualPayments({ event, container }: SubscriberArgs<PaymentEvent>) {
  const { payment_id: paymentId, order_id: orderId } = event.data;
  const { sellerId, customerId, params } = await orderNotice(container, orderId);

  if (event.name === AGESTYLES_EVENTS.PAYMENT_SUBMITTED) {
    await notifyAdmins(container, {
      event_code: "admin_payment_proof",
      params: { store: params.store, order_id: orderId },
      key: [event.name, paymentId],
    });
    if (!sellerId) return;
    await notifySellerMembers(container, {
      event_code: "seller_payment_proof",
      seller_id: sellerId,
      params,
      key: [event.name, paymentId],
    });
    return;
  }

  // The store recorded it itself (AG-208): nobody verified a proof.
  const byStore = event.data.by_store ? "1" : null;
  const reason =
    event.name === AGESTYLES_EVENTS.PAYMENT_VERIFIED
      ? null
      : (
          await container
            .resolve<ManualPaymentsService>("agestylesManualPayments")
            .retrievePayment(paymentId)
        ).rejection_reason;
  const [toSeller, toCustomer] = CODES[event.name as keyof typeof CODES];
  if (sellerId) {
    // The store learns whether it can prepare the order.
    await notifySellerMembers(container, {
      event_code: toSeller,
      seller_id: sellerId,
      params: { ...params, by_store: byStore, reason },
      key: [event.name, paymentId, "seller"],
    });
  }
  if (!customerId) return;
  await notifyCustomer(container, {
    event_code: toCustomer,
    customer_id: customerId,
    params: { ...params, by_store: byStore, reason },
    key: [event.name, paymentId],
  });
}

export default withNotificationRetries("notify-manual-payments", notifyManualPayments);

export const config: SubscriberConfig = {
  event: [
    AGESTYLES_EVENTS.PAYMENT_SUBMITTED,
    AGESTYLES_EVENTS.PAYMENT_VERIFIED,
    AGESTYLES_EVENTS.PAYMENT_REJECTED,
    AGESTYLES_EVENTS.PAYMENT_VOIDED,
  ],
  context: { subscriberId: "agestyles-notify-manual-payments" },
};

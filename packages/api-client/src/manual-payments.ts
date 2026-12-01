import type { StoreClient } from "./transport";

export type ManualPaymentMethod = "transfer" | "deposit" | "cash" | "other";

export type ManualPaymentProof = {
  id: string;
  status: "pending" | "verified" | "rejected";
  rejection_reason: string | null;
};

const orderPaymentsPath = (orderId: string) =>
  `/store/orders/${encodeURIComponent(orderId)}/manual-payments`;

export function listOrderPayments(client: StoreClient, orderId: string) {
  return client.fetch<{ manual_payments: ManualPaymentProof[] }>(orderPaymentsPath(orderId));
}

export function submitOrderPayment(
  client: StoreClient,
  orderId: string,
  body: {
    amount: string;
    currency_code: string;
    method: ManualPaymentMethod;
    reference: string;
    receipt_image_base64: string;
  },
) {
  return client.fetch<{ manual_payment: ManualPaymentProof }>(orderPaymentsPath(orderId), {
    method: "POST",
    body,
  });
}

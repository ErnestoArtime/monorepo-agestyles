import type { StoreClient } from "./transport";

export type ManualPaymentMethod = "transfer" | "deposit" | "cash" | "other";

export type ManualPaymentSubmission = {
  amount: string;
  currency_code: string;
  reference: string;
  /** The own proof still in review that this one takes the place of (AG-255). */
  replaces?: string;
} & (
  | { method: "cash"; receipt_image_base64?: string }
  | { method: Exclude<ManualPaymentMethod, "cash">; receipt_image_base64: string }
);

export type ManualPaymentProof = {
  id: string;
  status: "pending" | "verified" | "rejected";
  rejection_reason: string | null;
  /** The store undid a payment it had confirmed (AG-251). */
  voided_at?: string | null;
  amount?: number;
  currency_code?: string;
  method?: ManualPaymentMethod;
  reference?: string;
  created_at?: string;
};

const orderPaymentsPath = (orderId: string) =>
  `/store/orders/${encodeURIComponent(orderId)}/manual-payments`;

export function listOrderPayments(client: StoreClient, orderId: string) {
  return client.fetch<{ manual_payments: ManualPaymentProof[] }>(orderPaymentsPath(orderId));
}

export function submitOrderPayment(
  client: StoreClient,
  orderId: string,
  body: ManualPaymentSubmission,
) {
  return client.fetch<{ manual_payment: ManualPaymentProof }>(orderPaymentsPath(orderId), {
    method: "POST",
    body,
  });
}

/** AG-78: the CUP amount frozen in an order, when the buyer chose to pay in CUP. */
export type OrderSettlement = {
  currency: "cup";
  usd: number;
  rate: number;
  amount: number;
  valid_until: string;
  locked_at: string;
};

const settlementPath = (orderId: string) =>
  `/store/orders/${encodeURIComponent(orderId)}/settlement`;

export function getOrderSettlement(client: StoreClient, orderId: string) {
  return client.fetch<{ settlement: OrderSettlement | null }>(settlementPath(orderId));
}

export function setOrderSettlement(client: StoreClient, orderId: string, currency: "usd" | "cup") {
  return client.fetch<{ settlement: OrderSettlement | null }>(settlementPath(orderId), {
    method: "POST",
    body: { currency },
  });
}

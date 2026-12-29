import type { StoreClient } from "./transport";

/** «Cómo te pagan» (AG-257). The API checks everything again. */
export const ACCOUNT_CURRENCIES = ["CUP", "MLC", "USD"] as const;
export const MAX_ACCOUNTS = 3;
export type PaymentAccount = {
  holder: string;
  number: string;
  currency: (typeof ACCOUNT_CURRENCIES)[number];
  phone: string | null;
};
export type StorePayment = { accepts_cash: boolean; accounts: PaymentAccount[] };
export type OrderPaymentDetails = StorePayment & {
  order_id: string;
  seller_id: string;
  seller_name: string | null;
};
/** For who runs the store, with who changed it last. */
export type ManagedStorePayment = StorePayment & {
  changes: { id: string; at: string; by: string }[];
};

/** «9205 1299 7000 1234», easier to copy by hand and to compare. */
export const accountNumber = (number: string) => number.replace(/(.{4})(?=.)/g, "$1 ");

/** How to pay one of the signed-in buyer's own orders; null when the store wrote nothing. */
export async function getOrderPaymentDetails(
  client: StoreClient,
  orderId: string,
): Promise<OrderPaymentDetails | null> {
  const { payment } = await client.fetch<{ payment: OrderPaymentDetails | null }>(
    `/store/orders/${encodeURIComponent(orderId)}/payment-details`,
  );
  return payment;
}

/** How to pay each store of the purchase just made with this cart. */
export async function getPurchasePaymentDetails(
  client: StoreClient,
  cartId: string,
): Promise<OrderPaymentDetails[]> {
  const { payments } = await client.fetch<{ payments: OrderPaymentDetails[] }>(
    "/store/agestyles/payment-details",
    { method: "POST", body: { cart_id: cartId } },
  );
  return payments;
}

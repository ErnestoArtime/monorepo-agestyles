import type { StoreClient } from "./transport";

/** What the signed-in buyer can do with one of their orders (AG-255). */
export type BuyerOrderActions = {
  can_cancel: boolean;
  /** Why it was cancelled and who did it, when someone wrote it. */
  cancellation: { reason: string; by: "customer" | "store" | "marketplace" } | null;
  delivery_note: string | null;
  lines: {
    id: string;
    product_id: string | null;
    variant_id: string | null;
    offer_id: string | null;
    quantity: number;
  }[];
};

const path = (orderId: string) => `/store/agestyles/orders/${encodeURIComponent(orderId)}`;

export async function getBuyerOrderActions(client: StoreClient, orderId: string) {
  return (await client.fetch<{ order: BuyerOrderActions }>(path(orderId))).order;
}

export function cancelBuyerOrder(client: StoreClient, orderId: string, reason?: string) {
  return client.fetch<{ canceled: true; changed: boolean }>(`${path(orderId)}/cancel`, {
    method: "POST",
    body: reason ? { reason } : {},
  });
}

/** Emails the account the link that proves the mailbox of its purchases without account is theirs. */
export function sendGuestOrdersLink(client: StoreClient) {
  return client.fetch<{ sent: true }>("/store/agestyles/guest-orders/link", {
    method: "POST",
    body: {},
  });
}

/** Moves those purchases to the account. `linked` is how many. */
export function claimGuestOrders(client: StoreClient, token: string) {
  return client.fetch<{ linked: number }>("/store/agestyles/guest-orders/claim", {
    method: "POST",
    body: { token },
  });
}

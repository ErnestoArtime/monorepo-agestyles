import type {
  OrderQuoteAcceptResult,
  OrderQuoteCreateResult,
} from "@agestyles/domain/order-quotes";
import type { StoreClient } from "./transport";

/**
 * Quote-first Store API client.
 *
 * The server resolves the sellers from the cart offers, so the client only
 * sends the cart id. The Medusa SDK throws for non-2xx responses and does
 * not retain the business response body. Acceptances are never retried here.
 */

export type CreateOrderQuoteInput = {
  cartId: string;
  /** Stable per attempt; the API returns the same quote for a repeated key. */
  idempotencyKey: string;
};

export function createOrderQuote(
  client: StoreClient,
  { cartId, idempotencyKey }: CreateOrderQuoteInput,
) {
  return client.fetch<OrderQuoteCreateResult>("/store/order-quotes", {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
    body: { cart_id: cartId },
  });
}

export function acceptOrderQuote(client: StoreClient, quoteId: string, revision: number) {
  return client.fetch<OrderQuoteAcceptResult>(`/store/order-quotes/${quoteId}/accept`, {
    method: "POST",
    body: { revision },
  });
}

/** A conflict requires a new deliberate review, never another acceptance. */
export async function confirmOrderQuoteForReview(
  client: StoreClient,
  quoteId: string,
  revision: number,
): Promise<OrderQuoteAcceptResult | { status: "review_required" }> {
  try {
    return await acceptOrderQuote(client, quoteId, revision);
  } catch (error) {
    if (error && typeof error === "object" && "status" in error && error.status === 409) {
      return { status: "review_required" };
    }
    throw error;
  }
}

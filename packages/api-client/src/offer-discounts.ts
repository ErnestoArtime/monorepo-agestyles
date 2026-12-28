import type { OfferDiscount } from "@agestyles/domain/discounts";
import type { StoreClient } from "./transport";

export * from "@agestyles/domain/discounts";

/** Sales running now and quantity prices (AG-225); offers without any are left out. */
export async function listOfferDiscounts(
  client: StoreClient,
  filter: { productId: string } | { offerIds: string[] },
): Promise<{ discounts: Map<string, OfferDiscount>; endsInMs: number }> {
  const query =
    "productId" in filter
      ? { product_id: filter.productId }
      : { offer_ids: filter.offerIds.join(",") };
  const { now, discounts } = await client.fetch<{ now: string; discounts: OfferDiscount[] }>(
    "/store/agestyles/offer-discounts",
    { query },
  );
  return {
    discounts: new Map(discounts.map((row) => [row.offer_id, row])),
    /** Until the first of these sales ends, by the server's clock; Infinity without any. */
    endsInMs: Math.min(
      ...discounts.map(({ sale }) =>
        sale ? Date.parse(sale.ends_at) - Date.parse(now) : Infinity,
      ),
    ),
  };
}

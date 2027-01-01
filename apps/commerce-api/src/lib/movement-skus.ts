type Variant = { id?: string; sku?: string | null } | null;
type Item = { id: string; sku?: string | null; variants?: Variant[] | null };
type Offer = { sku?: string | null; product_variant?: Variant; inventory_item_link?: unknown };

/**
 * The SKU each piece has now (AG-304). The sheet writes it in the variant; the offer and the
 * inventory item keep the one they were created with, which only counts while the variant has none.
 */
export function currentSkus(items: Item[], offers: Offer[]): Map<string, string> {
  const offerOf = new Map(
    offers.flatMap((offer) =>
      ([offer.inventory_item_link ?? []].flat() as { inventory_item_id?: string }[]).flatMap(
        (link) => (link?.inventory_item_id ? [[link.inventory_item_id, offer] as const] : []),
      ),
    ),
  );
  return new Map(
    items.flatMap((item) => {
      const offer = offerOf.get(item.id);
      const variant =
        offer?.product_variant ?? (item.variants?.length === 1 ? item.variants[0] : null);
      const sku = variant?.sku || offer?.sku || item.sku;
      return sku ? [[item.id, sku] as const] : [];
    }),
  );
}

import { basePrice, type OfferPrice } from "./product-sale-rules";

/** Pure rules of the AI aids for the catalog (AG-228); the routes read the data and apply them. */
export type CategoryRow = {
  id: string;
  name: string;
  parent_category_id?: string | null;
  is_active?: boolean | null;
  is_internal?: boolean | null;
};

/** The categories a store can choose, with their parents («Moda › Calzado»), in a fixed order. */
export function categoryOptions(rows: CategoryRow[]): { id: string; path: string }[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return rows
    .filter((row) => row.is_active !== false && row.is_internal !== true)
    .map((row) => {
      const names: string[] = [];
      let current: CategoryRow | undefined = row;
      for (let depth = 0; current && depth < 8; depth += 1) {
        names.unshift(current.name);
        current = current.parent_category_id ? byId.get(current.parent_category_id) : undefined;
      }
      return { id: row.id, path: names.join(" › ") };
    })
    .sort((a, b) => a.path.localeCompare(b.path, "es"));
}

/** The cheapest offer of a product; `from` when its variants have different prices. */
export function lowestPrice(
  offers: { id: string; prices?: OfferPrice[] | null }[],
  /** Reduced price of the offers with a sale running. */
  sales: Map<string, number> = new Map(),
) {
  const priced = offers
    .map((offer) => ({
      offerId: offer.id,
      usd: Math.min(
        Number(basePrice((offer.prices ?? []).filter(Boolean))?.amount),
        sales.get(offer.id) ?? Infinity,
      ),
    }))
    .filter(({ usd }) => usd > 0)
    .sort((a, b) => a.usd - b.usd);
  if (!priced.length) return null;
  return { ...priced[0]!, from: priced.some(({ usd }) => usd !== priced[0]!.usd) };
}

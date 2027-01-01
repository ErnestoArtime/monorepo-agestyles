/**
 * In production the SKU lives on the store's Mercur offers (and their inventory items);
 * the product variants themselves have `sku` empty (AG-29). This reads the offer SKUs so
 * screens and the CSV import can fall back to them without writing any data.
 */
type Request = <T>(path: string, method?: string, body?: unknown) => Promise<T>;

type Offer = {
  in_stock?: boolean;
  sku?: string | null;
  variant_id?: string | null;
  product_id?: string | null;
  product_variant?: { id?: string | null } | null;
  inventory_quantity?: number | null;
  calculated_price?: { calculated_amount: number; currency_code: string } | null;
};

/** Lowest price of the product; `from` when its variants have different prices. */
export type OfferPrice = { amount: number; currency_code: string; from: boolean };

/** Map from variant id to the SKU of that variant's offer in the selected store. */
export async function loadOfferSkus(
  request: Request,
  sellerId: string,
): Promise<Map<string, string>> {
  return (await loadOfferIndex(request, sellerId)).skus;
}

/**
 * The store's offers read once: SKU per variant and the lowest regional price per product
 * («desde», used when sharing a product, AG-127).
 */
export async function loadOfferIndex(
  request: Request,
  sellerId: string,
  publicPrices?: Map<string, OfferPrice>,
): Promise<{
  skus: Map<string, string>;
  prices: Map<string, OfferPrice>;
  /** Units left of each product, adding its variants. */
  stock: Map<string, number>;
  variantStock: Map<string, number>;
  unattributed: Set<string>;
}> {
  const { regions } = await request<{ regions: { id: string }[] }>("/store/regions");
  const skus = new Map<string, string>();
  const prices = new Map<string, OfferPrice>();
  const stock = new Map<string, number>();
  const variantStock = new Map<string, number>();
  const unattributed = new Set<string>();
  const limit = 100;
  const read = (offset: number) =>
    request<{ offers?: Offer[]; count?: number }>(
      `/store/offers?limit=${limit}&offset=${offset}&region_id=${regions[0]?.id ?? ""}&seller_id=${sellerId}&fields=%2Binventory_quantity,%2Bin_stock,%2Bcalculated_price`,
    );
  // The first page says how many there are and the others come at once, not one after another.
  const first = await read(0);
  const total = first.offers?.length ? Math.min(first.count ?? 0, 5000) : 0;
  const offsets = Array.from(
    { length: Math.max(0, Math.ceil(total / limit) - 1) },
    (_, index) => (index + 1) * limit,
  );
  for (const page of [first, ...(await Promise.all(offsets.map(read)))]) {
    for (const offer of page.offers ?? []) {
      const variantId = offer.variant_id ?? offer.product_variant?.id;
      if (variantId && offer.sku && !skus.has(variantId)) skus.set(variantId, offer.sku);
      if (
        offer.product_id &&
        offer.inventory_quantity != null &&
        Number.isFinite(Number(offer.inventory_quantity))
      ) {
        const units = Math.max(0, Number(offer.inventory_quantity));
        stock.set(offer.product_id, (stock.get(offer.product_id) ?? 0) + units);
        if (variantId) variantStock.set(variantId, (variantStock.get(variantId) ?? 0) + units);
        else unattributed.add(offer.product_id);
      }
      const price = offer.calculated_price;
      const amount = Number(price?.calculated_amount);
      if (offer.product_id && price && Number.isFinite(amount)) {
        if (variantId && offer.in_stock === true && amount >= 0 && price.currency_code === "usd") {
          const prior = publicPrices?.get(variantId);
          publicPrices?.set(variantId, {
            amount: Math.min(amount, prior?.amount ?? amount),
            currency_code: price.currency_code,
            from: !!prior && (prior.from || prior.amount !== amount),
          });
        }
        const current = prices.get(offer.product_id);
        if (!current) {
          prices.set(offer.product_id, { amount, currency_code: price.currency_code, from: false });
        } else if (amount !== current.amount) {
          prices.set(offer.product_id, {
            amount: Math.min(amount, current.amount),
            currency_code: amount < current.amount ? price.currency_code : current.currency_code,
            from: true,
          });
        }
      }
    }
  }
  return { skus, prices, stock, variantStock, unattributed };
}

/** One offer of the store as its own list reads it, also for products not published yet. */
export type StoreOffer = {
  product_id: string;
  variant_id: string;
  sku: string | null;
  price: number | null;
  currency_code: string;
  available: number | null;
};

/**
 * Adds what the public offers leave out: drafts and stores still waiting for approval had their
 * price saved and the list said «Sin precio» (AG-247). What is public stays as buyers see it.
 */
export function addStoreOffers(
  index: Awaited<ReturnType<typeof loadOfferIndex>>,
  offers: StoreOffer[] = [],
): Awaited<ReturnType<typeof loadOfferIndex>> {
  const skus = new Map(index.skus);
  const prices = new Map(index.prices);
  const stock = new Map(index.stock);
  const variantStock = new Map(index.variantStock);
  const unattributed = new Set(index.unattributed);
  for (const offer of offers) {
    if (offer.sku && !skus.has(offer.variant_id)) skus.set(offer.variant_id, offer.sku);
    const id = offer.product_id;
    // A public product can also have variants absent from the storefront.
    if (offer.available != null && !variantStock.has(offer.variant_id)) {
      variantStock.set(offer.variant_id, offer.available);
      // Without a public variant ID we cannot tell which units were already counted.
      if (!unattributed.has(id)) stock.set(id, (stock.get(id) ?? 0) + offer.available);
    }
    if (index.prices.has(id) || index.stock.has(id)) continue;
    if (offer.price == null) continue;
    const current = prices.get(id);
    prices.set(id, {
      amount: Math.min(offer.price, current?.amount ?? Infinity),
      currency_code: offer.currency_code,
      from: current ? current.from || current.amount !== offer.price : false,
    });
  }
  return { skus, prices, stock, variantStock, unattributed };
}

/** Fills empty variant SKUs from the offers map (does not overwrite real variant SKUs). */
export function withOfferSkus<V extends { id: string; sku?: string | null }>(
  variants: V[] | undefined,
  skus: Map<string, string>,
): V[] | undefined {
  return variants?.map((variant) =>
    variant.sku ? variant : { ...variant, sku: skus.get(variant.id) ?? variant.sku },
  );
}

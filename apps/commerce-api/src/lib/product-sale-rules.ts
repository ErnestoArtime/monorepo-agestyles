import { MedusaError } from "@medusajs/framework/utils";

/** Pure rules of the price and first stock of a variant (AG-180); `product-sale` applies them. */
export type SaleInput = { variant_id: string; price: number; stock?: number };
export type OfferPrice = {
  id: string;
  amount: number;
  currency_code: string;
  min_quantity?: number | null;
  max_quantity?: number | null;
  price_rules?: { attribute: string; value: string }[] | null;
};

export const CURRENCY = "usd";
const MAX_PRICE = 1_000_000;

const invalid = (message: string): never => {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
};

/** The price a buyer pays without conditions: quantity prices and other rules are left alone. */
export const basePrice = (prices: OfferPrice[]): OfferPrice | undefined =>
  prices.find(
    (price) =>
      price?.currency_code === CURRENCY &&
      !price.min_quantity &&
      !price.max_quantity &&
      (price.price_rules ?? []).every((rule) => rule.attribute === "offer_id"),
  );

/** Prices «desde N unidades» (AG-225), without other conditions. */
export const quantityPrices = (prices: OfferPrice[]): OfferPrice[] =>
  prices
    .filter(
      (price) =>
        price?.currency_code === CURRENCY &&
        Number(price.min_quantity) > 1 &&
        !price.max_quantity &&
        (price.price_rules ?? []).every((rule) => rule.attribute === "offer_id"),
    )
    .sort((a, b) => Number(a.min_quantity) - Number(b.min_quantity));

const priceInput = (price: OfferPrice, amount = Number(price.amount)) => ({
  id: price.id,
  amount,
  currency_code: price.currency_code,
  ...(price.min_quantity ? { min_quantity: Number(price.min_quantity) } : {}),
  ...(price.max_quantity ? { max_quantity: Number(price.max_quantity) } : {}),
  rules: Object.fromEntries(
    (price.price_rules ?? [])
      .filter((rule) => rule.attribute !== "offer_id")
      .map((rule) => [rule.attribute, rule.value]),
  ),
});

/** The whole list again with the base price changed: Mercur removes the prices it is not given. */
export function withBasePrice(prices: OfferPrice[], amount: number) {
  const base = basePrice(prices);
  const kept = prices
    .filter(Boolean)
    .map((price) => priceInput(price, price === base ? amount : undefined));
  return base ? kept : [...kept, { amount, currency_code: CURRENCY }];
}

/** The whole list again with other quantity prices; the base and any other price stay. */
export function withTiers(prices: OfferPrice[], tiers: { min_quantity: number; amount: number }[]) {
  const current = quantityPrices(prices);
  return [
    ...prices
      .filter((price) => price && !current.includes(price))
      .map((price) => priceInput(price)),
    ...tiers.map(({ min_quantity, amount }) => {
      const same = current.find((price) => Number(price.min_quantity) === min_quantity);
      return same
        ? priceInput(same, amount)
        : { amount, currency_code: CURRENCY, min_quantity, rules: {} };
    }),
  ];
}

/** Checks the whole request before anything is written. */
export function parseSale(raw: SaleInput[], known: { id: string }[]): SaleInput[] {
  const ids = new Set(known.map((variant) => variant.id));
  const seen = new Set<string>();
  return raw.map(({ variant_id, price, stock }) => {
    if (!ids.has(variant_id)) invalid("Una de las variantes ya no pertenece a este producto.");
    if (seen.has(variant_id)) invalid("Una variante aparece dos veces.");
    seen.add(variant_id);
    if (
      !(price >= 0.01 && price <= MAX_PRICE) ||
      Math.abs(price * 100 - Math.round(price * 100)) > 1e-6
    )
      invalid("El precio debe ser entre 0,01 y 1.000.000, con dos decimales como máximo.");
    if (stock !== undefined && (!Number.isSafeInteger(stock) || stock < 0 || stock > 100_000))
      invalid("Las existencias deben ser un número entero entre 0 y 100.000.");
    return { variant_id, price: Math.round(price * 100) / 100, ...(stock ? { stock } : {}) };
  });
}

export type StockLevel = {
  location_id: string;
  stocked_quantity: number;
  reserved_quantity: number;
};

/** A reservation in one warehouse cannot consume stock in another. */
export function availableByLocation(
  levels: StockLevel[],
  allowed: ReadonlySet<unknown>,
): Record<string, number> {
  return Object.fromEntries(
    levels
      .filter((level) => level && allowed.has(level.location_id))
      .map((level) => [
        level.location_id,
        Math.max(0, Number(level.stocked_quantity) - Number(level.reserved_quantity ?? 0)),
      ]),
  );
}

type SummaryOffer = {
  product_id: string;
  variant_id: string;
  sku?: string | null;
  prices?: (OfferPrice | null)[];
  inventory_item_link?: unknown;
};

/** SKU, base price and free units of each offer, as the store sees them in its list (AG-247). */
export function summarizeOffers(offers: SummaryOffer[], allowed: ReadonlySet<unknown>) {
  return offers.map((offer) => {
    const price = basePrice((offer.prices ?? []).filter((row): row is OfferPrice => !!row));
    const links = [offer.inventory_item_link ?? []].flat().filter(Boolean) as {
      inventory_item?: { location_levels?: StockLevel[] };
    }[];
    return {
      product_id: offer.product_id,
      variant_id: offer.variant_id,
      sku: offer.sku ?? null,
      price: price ? Number(price.amount) : null,
      currency_code: CURRENCY,
      available:
        links.length === 1
          ? Object.values(
              availableByLocation(links[0].inventory_item?.location_levels ?? [], allowed),
            ).reduce((sum, quantity) => sum + quantity, 0)
          : null,
    };
  });
}

/** Like the sheet, only count a single unambiguous item of this store. */
export function unpricedDraftStock(
  variants: {
    id: string;
    product_id: string;
    product?: { status: string };
    sku?: string | null;
    inventory_items?: {
      inventory_item_id: string;
      inventory?: { location_levels?: StockLevel[] };
    }[];
  }[],
  offered: ReadonlySet<string>,
  owned: ReadonlySet<string>,
  allowed: ReadonlySet<string>,
) {
  return variants.flatMap((variant) => {
    if (variant.product?.status !== "draft" || offered.has(variant.id)) return [];
    const links = (variant.inventory_items ?? []).filter((link) =>
      owned.has(link?.inventory_item_id),
    );
    if (links.length !== 1) return [];
    const levels = links[0].inventory?.location_levels ?? [];
    const quantities = Object.values(availableByLocation(levels, allowed));
    if (!quantities.length) return [];
    return [
      {
        product_id: variant.product_id,
        variant_id: variant.id,
        sku: variant.sku ?? null,
        price: null,
        currency_code: CURRENCY,
        available: quantities.reduce((sum, quantity) => sum + quantity, 0),
      },
    ];
  });
}

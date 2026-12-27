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

/** The whole list again with the base price changed: Mercur removes the prices it is not given. */
export function withBasePrice(prices: OfferPrice[], amount: number) {
  const base = basePrice(prices);
  const kept = prices.filter(Boolean).map((price) => ({
    id: price.id,
    amount: price === base ? amount : Number(price.amount),
    currency_code: price.currency_code,
    ...(price.min_quantity ? { min_quantity: Number(price.min_quantity) } : {}),
    ...(price.max_quantity ? { max_quantity: Number(price.max_quantity) } : {}),
    rules: Object.fromEntries(
      (price.price_rules ?? [])
        .filter((rule) => rule.attribute !== "offer_id")
        .map((rule) => [rule.attribute, rule.value]),
    ),
  }));
  return base ? kept : [...kept, { amount, currency_code: CURRENCY }];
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

import {
  percentOff,
  saleIsLive,
  shortDay,
  type OfferSale,
  type QuantityTier,
} from "@agestyles/api-client/offer-discounts";

/** Sale and quantity prices of one variant of the store (AG-225). */
export type VariantDiscount = {
  variant_id: string;
  offer_id: string;
  price: number;
  sale: OfferSale | null;
  tiers: QuantityTier[];
};
export type ProductSale = Pick<OfferSale, "starts_at" | "ends_at"> & { product_id: string };

/** «Rebajado hasta el 5 ene», or from when if it has not started. */
export const saleLabel = (sale: Pick<OfferSale, "starts_at" | "ends_at">, now = new Date()) =>
  saleIsLive(sale, now)
    ? `Rebajado hasta el ${shortDay(sale.ends_at)}`
    : `Rebaja desde el ${shortDay(sale.starts_at ?? sale.ends_at)}`;

/** One label per product: the running sale that ends first, or else the next to start. */
export function salesByProduct(sales: ProductSale[], now = new Date()): Map<string, string> {
  const order = (sale: ProductSale) =>
    saleIsLive(sale, now) ? `0${sale.ends_at}` : `1${sale.starts_at}`;
  const chosen = new Map<string, ProductSale>();
  for (const sale of sales) {
    const known = chosen.get(sale.product_id);
    if (!known || order(sale) < order(known)) chosen.set(sale.product_id, sale);
  }
  return new Map([...chosen].map(([id, sale]) => [id, saleLabel(sale, now)]));
}

const number = (text: string) => {
  const value = Number(text.trim().replace(",", "."));
  return text.trim() && Number.isFinite(value) ? value : null;
};

export type ReducedKind = "percent" | "amount";
export type TierDraft = { units: string; value: string };

/** What is sent for a typed value; the server checks it against the normal price. */
export const reducedValue = (kind: ReducedKind, text: string) => {
  const value = number(text);
  return value === null ? null : { [kind]: value };
};

/** The rows with something typed; null when one is half filled. */
export function tierRows(kind: ReducedKind, drafts: TierDraft[]) {
  const rows = drafts
    .filter(({ units, value }) => units.trim() || value.trim())
    .map(({ units, value }) => {
      const min_quantity = number(units);
      const reduced = reducedValue(kind, value);
      return min_quantity === null || !reduced ? null : { min_quantity, ...reduced };
    });
  return rows.includes(null) ? null : (rows as NonNullable<(typeof rows)[number]>[]);
}

/** Closed-block summary of the chosen variants. */
export function saleSummary(rows: VariantDiscount[], now = new Date()) {
  const reduced = rows.filter(({ sale, price }) => sale && sale.amount < price);
  if (!reduced.length) return "Sin rebaja";
  const { sale, price } = reduced[0];
  const label = saleLabel(sale!, now);
  if (reduced.length < rows.length)
    return `${label} · ${reduced.length} de ${rows.length} variantes`;
  return rows.length === 1
    ? `${label} · -${percentOff(Math.min(price, sale!.before), sale!.amount)} %`
    : label;
}

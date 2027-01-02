import type { Filters } from "./inventory-analysis";
import type { StoreOffer } from "./offer-skus";

export type PriceSource = "pending" | "verified" | "unavailable" | "not-authorized";
export type PriceRead = { scope: string; source: PriceSource };
type PriceResponse = { offers?: unknown } | null;

/** A successful empty array is evidence of absence; null or malformed replies are not. */
export function verifiedPriceOffers(response: PriceResponse): StoreOffer[] | null {
  if (!Array.isArray(response?.offers)) return null;
  const variants = new Set<string>();
  for (const offer of response.offers) {
    if (
      !offer ||
      typeof offer.product_id !== "string" ||
      !offer.product_id ||
      typeof offer.variant_id !== "string" ||
      !offer.variant_id ||
      variants.has(offer.variant_id) ||
      !(offer.sku === null || typeof offer.sku === "string") ||
      typeof offer.currency_code !== "string" ||
      !(offer.available === null || Number.isFinite(offer.available)) ||
      !(offer.price === null || (Number.isFinite(offer.price) && offer.price >= 0))
    )
      return null;
    variants.add(offer.variant_id);
  }
  return response.offers;
}

/** Never use a previous store/member's price response, even for one render. */
export function priceSourceFor(
  canPrice: boolean,
  scope: string,
  read: PriceRead | null,
): PriceSource {
  if (!canPrice) return "not-authorized";
  return read?.scope === scope ? read.source : "pending";
}

export function inventoryPricePolicy(source: PriceSource, filters: Filters) {
  const prices = source === "verified";
  const suspended = !prices && Boolean(filters.min?.trim() || filters.max?.trim());
  return {
    prices,
    suspended,
    effectiveFilters: prices ? filters : { ...filters, min: undefined, max: undefined },
    // A price-filtered selection cannot become a different stock-only export silently.
    exportAllowed: !suspended && source !== "pending",
  };
}

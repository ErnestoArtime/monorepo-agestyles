import { basePrice, type OfferPrice } from "./product-sale-rules";

/** Base USD price of one already-scoped offer. Relation payload is not authorization:
 * an explicit rule for a different offer is rejected. No tier or promotion is selected.
 * Shared by the future summary and the exact inventory reader after review.
 */
export function ownedInventoryBasePrice(offerId: string, rawPrices: unknown) {
  let inconsistent = false;
  if (rawPrices === undefined || (rawPrices !== null && !Array.isArray(rawPrices)))
    inconsistent = true;
  const rows = Array.isArray(rawPrices) ? rawPrices : [];
  const candidates: OfferPrice[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      inconsistent = true;
      continue;
    }
    const row = raw as Record<string, unknown>;
    if (row.price_rules != null && !Array.isArray(row.price_rules)) {
      inconsistent = true;
      continue;
    }
    const rules = Array.isArray(row.price_rules) ? row.price_rules : [];
    if (rules.some((rule) => !rule || typeof rule !== "object" || Array.isArray(rule))) {
      inconsistent = true;
      continue;
    }
    if (rules.some((rule) => rule.attribute === "offer_id" && rule.value !== offerId)) {
      inconsistent = true;
      continue;
    }
    const base = basePrice([row as OfferPrice]);
    if (base) candidates.push(base);
  }
  if (candidates.length > 1) inconsistent = true;
  const selected = candidates.length === 1 ? candidates[0] : undefined;
  const rawAmount: unknown = selected?.amount;
  const parsed =
    typeof rawAmount === "number" || (typeof rawAmount === "string" && rawAmount.trim() !== "")
      ? Number(rawAmount)
      : NaN;
  const price = Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  if (selected && price === null) inconsistent = true;
  return { price, currencyCode: selected?.currency_code ?? "", inconsistent };
}

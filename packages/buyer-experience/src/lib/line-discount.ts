import {
  offeredPrice,
  percentOff,
  saleNote,
  type OfferDiscount,
} from "@agestyles/api-client/offer-discounts";

type Line = {
  quantity: number;
  unit_price?: number | null;
  metadata?: Record<string, unknown> | null;
};

export const lineOfferId = (item: Line) =>
  typeof item.metadata?.offer_id === "string" ? item.metadata.offer_id : null;

/**
 * Why a cart line costs less than normal (AG-225): what the whole line was before and a short
 * reason. Null unless it explains exactly the price the server put in the cart.
 */
export function lineDiscount(
  item: Line,
  discounts: ReadonlyMap<string, OfferDiscount>,
): { before: number; note: string } | null {
  const discount = discounts.get(lineOfferId(item) ?? "");
  if (!discount) return null;
  const { amount, before, reason, ends_at } = offeredPrice(discount, item.quantity);
  if (before === null || amount !== Number(item.unit_price)) return null;
  const off = percentOff(before, amount);
  return {
    before: before * item.quantity,
    note:
      reason === "sale"
        ? saleNote(before, amount, ends_at)
        : `${off ? `-${off} % · ` : ""}Precio por cantidad`,
  };
}

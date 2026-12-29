import type { OfferNow } from "./cart-stock";

/** What is left of an order to buy it again; `short` when something is missing or incomplete. */
export function reorderLines(
  lines: readonly { offer_id: string | null; quantity: number }[],
  offers: ReadonlyMap<string, Pick<OfferNow, "in_stock" | "inventory_quantity">>,
) {
  const add: { offerId: string; quantity: number }[] = [];
  let short = false;
  for (const { offer_id, quantity } of lines) {
    const offer = offer_id ? offers.get(offer_id) : undefined;
    if (!offer_id || !offer || offer.in_stock === false) {
      short = true;
      continue;
    }
    const left = offer.inventory_quantity;
    const units = typeof left === "number" && left > 0 ? Math.min(quantity, left) : quantity;
    if (units < quantity) short = true;
    add.push({ offerId: offer_id, quantity: units });
  }
  return { add, short };
}

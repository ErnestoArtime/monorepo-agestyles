export type Receipt = {
  seller_id: string;
  inventory_item_id: string | null;
  location_id: string;
  type: string;
  delta: number;
  quantity_before: number;
  quantity_after: number;
  /** Server confirmed no level existed in any warehouse for this exact item. */
  first_entry?: true;
};
type Level = { item: string; location: string; stock: number; reserved: number };
type Offer = {
  id: string;
  seller: string;
  managed: boolean;
  priced: boolean;
  item?: string;
  levels: Level[];
};
export type Snapshot = { product: string; offers: Offer[] };
export type RestockCandidate = { before: Snapshot; receipt: Receipt };

const levelKey = (level: Level) => `${level.item}:${level.location}`;
const knownZero = (offers: Offer[]) =>
  offers.length > 0 &&
  offers.every(
    (offer) =>
      offer.managed && offer.levels.length > 0 && offer.levels.every((level) => level.stock === 0),
  );
const receiptLevel = (offer: Offer, receipt: Receipt) =>
  offer.levels.find(
    (level) => level.item === receipt.inventory_item_id && level.location === receipt.location_id,
  );

/** Same identity and stock except for this received quantity; reject changed links or concurrent edits. */
export function verifiedRestock(candidate: RestockCandidate, after: Snapshot | null) {
  const { before, receipt } = candidate;
  if (
    receipt.type !== "alta" ||
    receipt.quantity_before !== 0 ||
    receipt.quantity_after <= 0 ||
    receipt.delta !== receipt.quantity_after ||
    !receipt.inventory_item_id
  )
    return null;
  if (!after || before.product !== after.product) return null;
  const sameScope = (priorOffers: Offer[], nextOffers: Offer[]) => {
    if (priorOffers.length !== nextOffers.length) return false;
    const previous = new Map(priorOffers.map((offer) => [offer.id, offer]));
    for (const offer of nextOffers) {
      const old = previous.get(offer.id);
      if (
        !old ||
        old.seller !== offer.seller ||
        old.managed !== offer.managed ||
        old.priced !== offer.priced ||
        old.levels.length !== offer.levels.length
      )
        return false;
      const levels = new Map(old.levels.map((level) => [levelKey(level), level]));
      for (const level of offer.levels) {
        const prior = levels.get(levelKey(level));
        if (!prior) return false;
        const received =
          level.item === receipt.inventory_item_id &&
          level.location === receipt.location_id &&
          offer.seller === receipt.seller_id;
        if (
          received
            ? prior.stock !== receipt.quantity_before || level.stock !== receipt.quantity_after
            : prior.stock !== level.stock
        )
          return false;
      }
    }
    return true;
  };
  const own = before.offers.filter((offer) => offer.seller === receipt.seller_id);
  const receiving = after.offers.filter((offer) => offer.seller === receipt.seller_id);
  if (!sameScope(own, receiving)) return null;
  // No reservation release or backorder; the receipt itself must make a buyable unit.
  const received = receiving.some((offer) => {
    const level = receiptLevel(offer, receipt);
    return offer.managed && offer.priced && !!level && level.stock > level.reserved;
  });
  if (!knownZero(own) || !received) return null;
  return {
    catalog_restock_product_id: before.product,
    catalog_restock_global: knownZero(before.offers) && sameScope(before.offers, after.offers),
  };
}

import { lineOfferId } from "./line-discount";

type CartOfferSnapshot = {
  id: string;
  region_id?: string | null;
  customer_id?: string | null;
  sales_channel_id?: string | null;
  items?: ReadonlyArray<{
    id: string;
    quantity: number;
    metadata?: Record<string, unknown> | null;
  }> | null;
};

/** The complete read identity, including an offer replacement on a line with unchanged quantity. */
export function cartOfferReadKey(cart: CartOfferSnapshot | null): string {
  return JSON.stringify([
    cart?.id,
    cart?.region_id,
    cart?.customer_id,
    cart?.sales_channel_id,
    (cart?.items ?? []).map((item) => [
      item.id,
      item.quantity,
      typeof item.metadata?.offer_id === "string" ? item.metadata.offer_id : null,
    ]),
  ]);
}

/** Whose cart and where: what was read for another one is never shown. */
const cartScope = (cart: CartOfferSnapshot | null) =>
  JSON.stringify([cart?.id, cart?.region_id, cart?.customer_id, cart?.sales_channel_id]);

const offersOf = (cart: CartOfferSnapshot | null) =>
  (cart?.items ?? []).flatMap((item) => lineOfferId(item) ?? []);

/** What a read asked for, to know later which carts it still speaks about. */
export const cartOfferRead = (cart: CartOfferSnapshot | null) => ({
  scope: cartScope(cart),
  asked: new Set(offersOf(cart)),
});

/**
 * Changing a quantity or taking a line out keeps the stores and units of the last read until the
 * new one arrives (AG-360). A product it did not ask about is unknown, not «Ya no está a la venta».
 */
export const stillDescribes = (
  read: ReturnType<typeof cartOfferRead>,
  cart: CartOfferSnapshot | null,
) => read.scope === cartScope(cart) && offersOf(cart).every((id) => read.asked.has(id));

type ReadTicket = { key: string; generation: number };

/** Supersede old responses, even two concurrent requests for the same snapshot. */
export function createCartOfferReadGuard() {
  let generation = 0;
  return {
    begin(key: string): ReadTicket {
      return { key, generation: ++generation };
    },
    accepts(ticket: ReadTicket, currentKey: string): boolean {
      return ticket.generation === generation && ticket.key === currentKey;
    },
  };
}

import { listOffersById, type StoreOffer } from "@agestyles/api-client/store";
import type { HttpTypes } from "@medusajs/types";
import { useCallback, useEffect, useRef, useState } from "react";
import { sdk } from "../config";
import {
  cartOfferRead,
  cartOfferReadKey,
  createCartOfferReadGuard,
  stillDescribes,
} from "../lib/cart-offer-read";
import { lineOfferId } from "../lib/line-discount";

/** What the shop sells now of the lines in the cart; null when it does not answer. */
export const readCartOffers = (cart: HttpTypes.StoreCart) =>
  listOffersById(
    sdk.client,
    (cart.items ?? []).flatMap((item) => lineOfferId(item) ?? []),
    cart.region_id ?? "",
  ).catch(() => null);

/** Stores and units left of the cart (AG-255), read when it opens and each time a line changes. */
export function useCartOffers(cart: HttpTypes.StoreCart | null) {
  const key = cartOfferReadKey(cart);
  const [snapshot, setSnapshot] = useState<
    (ReturnType<typeof cartOfferRead> & { offers: Map<string, StoreOffer> }) | null
  >(null);
  const latest = useRef({ cart, key });
  latest.current = { cart, key };
  const guard = useRef<ReturnType<typeof createCartOfferReadGuard> | null>(null);
  if (!guard.current) guard.current = createCartOfferReadGuard();
  const check = useCallback(async () => {
    const asked = latest.current;
    const ticket = guard.current!.begin(asked.key);
    if (!asked.cart?.items?.length) return null;
    const found = await readCartOffers(asked.cart);
    if (found && guard.current!.accepts(ticket, latest.current.key))
      setSnapshot({ ...cartOfferRead(asked.cart), offers: found });
    // The submit handler still receives its own fresh read and revalidates independently.
    return found;
  }, []);
  useEffect(() => {
    setSnapshot((previous) =>
      previous && stillDescribes(previous, latest.current.cart) ? previous : null,
    );
    void check();
  }, [check, key]);
  return { offers: snapshot && stillDescribes(snapshot, cart) ? snapshot.offers : null, check };
}

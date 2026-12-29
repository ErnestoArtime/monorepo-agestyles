import { listOffersById, type StoreOffer } from "@agestyles/api-client/store";
import type { HttpTypes } from "@medusajs/types";
import { useCallback, useEffect, useRef, useState } from "react";
import { sdk } from "../config";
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
  const [offers, setOffers] = useState<Map<string, StoreOffer> | null>(null);
  const latest = useRef(cart);
  latest.current = cart;
  const check = useCallback(async () => {
    const asked = latest.current;
    if (!asked?.items?.length) return null;
    const found = await readCartOffers(asked);
    if (found && latest.current?.id === asked.id) setOffers(found);
    return found;
  }, []);
  const key = JSON.stringify([
    cart?.id,
    (cart?.items ?? []).map((item) => [item.id, item.quantity]),
  ]);
  useEffect(() => {
    void check();
  }, [check, key]);
  return { offers, check };
}

import { listOfferDiscounts, type OfferDiscount } from "@agestyles/api-client/offer-discounts";
import { useEffect, useState } from "react";
import { sdk } from "../config";
import { lineOfferId } from "../lib/line-discount";

type Line = Parameters<typeof lineOfferId>[0];
const NONE: ReadonlyMap<string, OfferDiscount> = new Map();

/** Sales and quantity prices of the offers in the cart, read again when a line changes of price. */
export function useOfferDiscounts(items: Line[] | null | undefined) {
  const [discounts, setDiscounts] = useState(NONE);
  const key = JSON.stringify(
    (items ?? []).map((item) => [lineOfferId(item), item.unit_price]).filter(([id]) => id),
  );
  useEffect(() => {
    const offerIds = [...new Set((JSON.parse(key) as [string, number][]).map(([id]) => id))];
    if (!offerIds.length) return;
    let active = true;
    listOfferDiscounts(sdk.client, { offerIds: offerIds.slice(0, 100) })
      .then((found) => {
        if (active) setDiscounts(found.discounts);
      })
      // Only the explanation is missing: the price is the one of the cart.
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [key]);
  return discounts;
}

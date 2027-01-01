import type { HttpTypes } from "@medusajs/types";

export function checkoutAmounts(
  cart: {
    item_subtotal?: number | null;
    item_total?: number | null;
    shipping_total?: number | null;
    total?: number | null;
  },
  shippingCommitted: boolean,
  /** Price of the chosen option of each store; empty while a store is missing. */
  selectedAmounts: readonly (number | null | undefined)[],
) {
  const subtotal = cart.item_subtotal ?? cart.item_total ?? undefined;
  const shippingKnown =
    shippingCommitted &&
    selectedAmounts.length > 0 &&
    selectedAmounts.every((amount) => typeof amount === "number" && Number.isFinite(amount)) &&
    typeof cart.shipping_total === "number" &&
    Number.isFinite(cart.shipping_total);
  // Chosen but not saved yet: the options' own prices, so the summary answers at once. Coupons
  // only lower products, whose discount is already in `item_total`; the server says the last word.
  const chosen =
    selectedAmounts.length > 0 &&
    selectedAmounts.every((amount) => typeof amount === "number" && Number.isFinite(amount))
      ? selectedAmounts.reduce<number>((sum, amount) => sum + (amount ?? 0), 0)
      : undefined;
  return {
    subtotal,
    shipping: shippingKnown
      ? (cart.shipping_total ?? undefined)
      : shippingCommitted
        ? undefined
        : chosen,
    total:
      shippingKnown && typeof cart.total === "number" && Number.isFinite(cart.total)
        ? cart.total
        : !shippingCommitted && chosen !== undefined && typeof cart.item_total === "number"
          ? Math.round((cart.item_total + chosen) * 100) / 100
          : undefined,
  };
}

/** A second tab or an updated promotion can change the cart after the buyer saw the total. */
export function checkoutSnapshot(cart: HttpTypes.StoreCart) {
  const address = (value: HttpTypes.StoreCart["shipping_address"]) => [
    value?.first_name,
    value?.last_name,
    value?.phone,
    value?.address_1,
    value?.address_2,
    value?.city,
    value?.postal_code,
    value?.country_code,
    value?.metadata?.location,
  ];
  return JSON.stringify([
    cart.id,
    cart.email,
    cart.currency_code,
    cart.total,
    cart.shipping_total,
    cart.discount_total,
    address(cart.shipping_address),
    address(cart.billing_address),
    (cart.items ?? []).map((item) => [item.id, item.quantity, item.unit_price]).sort(),
    (cart.shipping_methods ?? [])
      .map((method) => [method.shipping_option_id, method.amount])
      .sort(),
    (cart.promotions ?? []).map((promotion) => promotion.code).sort(),
  ]);
}

/** A store coupon is stored as «tienda~CÓDIGO». Automatic promotions can appear before it. */
export function appliedCouponCode(
  promotions?: { code?: string | null; is_automatic?: boolean | null }[] | null,
) {
  const stored = promotions?.find(
    ({ code, is_automatic }) => !is_automatic && code?.includes("~"),
  )?.code;
  return stored ? stored.slice(stored.indexOf("~") + 1) : null;
}
